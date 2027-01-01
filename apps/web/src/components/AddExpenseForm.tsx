import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useManilaToday } from '../hooks/useManilaToday';
import {
  CATEGORY_PRIVACY_TEXT,
  DEFAULT_CATEGORIES,
  categorizeExpense,
  createSubcategory,
  fromDbAccountType,
  getCategoryExpenseCount,
  getLearnedRules,
  getManilaDateString,
  getSubcategoryExpenseCount,
  getUserSafeErrorMessage,
  normalizeCategorizationText,
  pesosToCentavos,
  removeOrHideCategory,
  removeSubcategory,
  saveLearnedRule,
} from '../api';
import {
  AccountWallet,
  CategoryName,
  ExpenseCategory,
  ExpenseSubcategory,
} from '@chestlist/domain/types';
import {
  CategoryDeleteConfirmPayload,
  CategoryDeleteModal,
  PendingCategoryRemoval,
} from './CategoryDeleteModal';
import {
  Plus,
  Check,
  AlertCircle,
  RefreshCw,
  Sparkles,
  SlidersHorizontal,
  X,
  Pencil,
  Trash2,
  EyeOff,
} from 'lucide-react';

interface AddExpenseFormProps {
  categories?: ExpenseCategory[];
  useSubcategories?: boolean;
  accounts?: AccountWallet[];
  onExpenseAdded: (expense: {
    title: string;
    amountCentavos: number;
    category: CategoryName;
    categoryId?: string;
    subcategoryId?: string | null;
    subcategoryLabel?: string | null;
    categoryConfidence?: number | null;
    subcategoryConfidence?: number | null;
    categoryUserConfirmed?: boolean;
    date: string;
    account?: string;
  }) => Promise<void>;
  defaultAccount?: string;
  onSubcategoryCreated?: () => Promise<void>;
  onCategoriesChanged?: () => Promise<void>;
  onOpenManageCategories?: () => void;
  showToast?: (message: string) => void;
}

export const AddExpenseForm: React.FC<AddExpenseFormProps> = ({
  categories = DEFAULT_CATEGORIES,
  useSubcategories = true,
  accounts = [],
  onExpenseAdded,
  defaultAccount = 'GCash',
  onSubcategoryCreated,
  onCategoriesChanged,
  onOpenManageCategories,
  showToast,
}) => {
  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const activeCategories = categories.filter((c) => !c.isArchived);

  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState<string | null>(null);
  const [categoryConfidence, setCategoryConfidence] = useState<number | null>(null);
  const [subcategoryConfidence, setSubcategoryConfidence] = useState<number | null>(null);
  const [isCategoryOverridden, setIsCategoryOverridden] = useState(false);
  const [clearedForText, setClearedForText] = useState<string | null>(null);
  const [suggestedNewSubcategory, setSuggestedNewSubcategory] = useState<string | null>(null);
  const [categorizeStatus, setCategorizeStatus] = useState<'idle' | 'loading' | 'suggested' | 'manual'>('idle');
  const [aiErrorInfo, setAiErrorInfo] = useState<{
    code: string;
    status?: number;
    message: string;
  } | null>(null);
  const [failedForText, setFailedForText] = useState<string | null>(null);
  const [showAiErrorDetails, setShowAiErrorDetails] = useState(false);
  const [isChangingCategory, setIsChangingCategory] = useState(false);
  const [isPickerEditMode, setIsPickerEditMode] = useState(false);

  // Picker delete/hide modal state
  const [pendingRemoval, setPendingRemoval] = useState<PendingCategoryRemoval | null>(null);
  const [isRemovingCategory, setIsRemovingCategory] = useState(false);
  const [removeModalError, setRemoveModalError] = useState<string | null>(null);

  // Add subcategory inline state
  const [isAddingSub, setIsAddingSub] = useState(false);
  const [newSubLabel, setNewSubLabel] = useState('');
  const [isCreatingSub, setIsCreatingSub] = useState(false);
  const [subCreateError, setSubCreateError] = useState<string | null>(null);

  const today = useManilaToday();
  const [date, setDate] = useState(today);
  // Left open past midnight: a new expense should land on the new day unless a date was picked.
  const [formDay, setFormDay] = useState(today);
  if (formDay !== today) {
    setFormDay(today);
    if (date === formDay) setDate(today);
  }
  const [account, setAccount] = useState(() => activeAccounts[0]?.name || defaultAccount);

  const [isLoading, setIsLoading] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [hasError, setHasError] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFetchedTextRef = useRef<string | null>(null);
  const inFlightTextRef = useRef<string | null>(null);

  useEffect(() => {
    if (activeAccounts.length > 0 && !activeAccounts.some((a) => a.name === account)) {
      setAccount(activeAccounts[0].name);
    }
  }, [activeAccounts, account]);

  const parseAmountCentavos = useCallback((amtStr: string): number | null => {
    const parsedAmt = parseFloat(amtStr);
    return !isNaN(parsedAmt) && parsedAmt > 0 ? pesosToCentavos(parsedAmt) : null;
  }, []);

  const isClearedForText = useCallback(
    (desc: string) =>
      clearedForText !== null && normalizeCategorizationText(desc) === clearedForText,
    [clearedForText]
  );

  const isFailedForText = useCallback(
    (desc: string) =>
      failedForText !== null && normalizeCategorizationText(desc) === failedForText,
    [failedForText]
  );

  const runCategorization = useCallback(
    async (desc: string, amtStr: string, force = false) => {
      const trimmed = desc.trim();
      const normalized = normalizeCategorizationText(trimmed);
      if (trimmed.length < 3 || isCategoryOverridden || isClearedForText(trimmed)) return;
      if (!force) {
        if (
          isFailedForText(trimmed) ||
          inFlightTextRef.current === normalized ||
          lastFetchedTextRef.current === normalized
        ) {
          return;
        }
      }

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (activeAbortRef.current && inFlightTextRef.current !== normalized) {
        activeAbortRef.current.abort();
      } else if (force && activeAbortRef.current) {
        activeAbortRef.current.abort();
      }

      const amountCentavos = parseAmountCentavos(amtStr);
      const controller = new AbortController();
      activeAbortRef.current = controller;
      inFlightTextRef.current = normalized;
      const seq = ++reqSeqRef.current;

      setCategorizeStatus('loading');
      setAiErrorInfo(null);
      setShowAiErrorDetails(false);
      if (force) {
        setFailedForText(null);
      }
      setSuggestedNewSubcategory(null);
      setCategoryError(null);

      try {
        const res = await categorizeExpense({
          description: trimmed,
          amountCentavos,
          signal: controller.signal,
          isRetry: force,
        });

        if (seq !== reqSeqRef.current || controller.signal.aborted) return;

        if (res.aiFailed) {
          lastFetchedTextRef.current = null;
          setFailedForText(normalized);
          setAiErrorInfo({
            code: res.errorCode || 'server_error',
            status: res.errorStatus,
            message: res.errorMessage || 'Could not reach AI service.',
          });
          setShowAiErrorDetails(false);
          setSelectedCategoryId(null);
          setSelectedSubcategoryId(null);
          setCategoryConfidence(null);
          setSubcategoryConfidence(null);
          setSuggestedNewSubcategory(null);
          setCategorizeStatus('manual');
          setIsChangingCategory(true);
          return;
        }

        lastFetchedTextRef.current = normalized;
        setFailedForText(null);
        setAiErrorInfo(null);
        setShowAiErrorDetails(false);

        if (res.needsManualPicker || !res.categoryId) {
          setSelectedCategoryId(null);
          setSelectedSubcategoryId(null);
          setCategoryConfidence(res.categoryConfidence);
          setSubcategoryConfidence(0);
          setSuggestedNewSubcategory(null);
          setCategorizeStatus('manual');
          setIsChangingCategory(true);
        } else {
          setSelectedCategoryId(res.categoryId);
          setSelectedSubcategoryId(useSubcategories ? res.subcategoryId : null);
          setCategoryConfidence(res.categoryConfidence);
          setSubcategoryConfidence(useSubcategories ? res.subcategoryConfidence : 0);
          setSuggestedNewSubcategory(
            useSubcategories && !res.subcategoryId ? res.newSubcategorySuggestion : null
          );
          setCategorizeStatus('suggested');
        }
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        if (seq !== reqSeqRef.current) return;
        if (import.meta.env.DEV) {
          console.error('[Chestlist][AddExpenseForm] Categorization error:', err);
        }
        lastFetchedTextRef.current = null;
        setFailedForText(normalized);
        setAiErrorInfo({
          code: 'server_error',
          message: err?.message || 'Unexpected categorization error.',
        });
        setShowAiErrorDetails(false);
        setSelectedCategoryId(null);
        setSelectedSubcategoryId(null);
        setSuggestedNewSubcategory(null);
        setCategorizeStatus('manual');
        setIsChangingCategory(true);
      } finally {
        if (seq === reqSeqRef.current) {
          inFlightTextRef.current = null;
          if (activeAbortRef.current === controller) {
            activeAbortRef.current = null;
          }
        }
      }
    },
    [isCategoryOverridden, isClearedForText, isFailedForText, parseAmountCentavos, useSubcategories]
  );

  // 700 ms debounce while typing when text >= 3 chars
  useEffect(() => {
    const trimmed = title.trim();
    const normalized = normalizeCategorizationText(trimmed);
    if (isCategoryOverridden || isClearedForText(trimmed) || isFailedForText(trimmed)) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (trimmed.length < 3) {
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
      reqSeqRef.current += 1;
      inFlightTextRef.current = null;
      lastFetchedTextRef.current = null;
      setSelectedCategoryId(null);
      setSelectedSubcategoryId(null);
      setCategoryConfidence(null);
      setSubcategoryConfidence(null);
      setSuggestedNewSubcategory(null);
      setAiErrorInfo(null);
      setFailedForText(null);
      setShowAiErrorDetails(false);
      setCategorizeStatus('idle');
      return;
    }

    if (
      lastFetchedTextRef.current === normalized ||
      inFlightTextRef.current === normalized
    ) {
      return;
    }

    // Cancel any older pending request for a different description
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
      inFlightTextRef.current = null;
    }

    setCategorizeStatus('loading');
    setAiErrorInfo(null);
    setShowAiErrorDetails(false);
    setSuggestedNewSubcategory(null);
    setCategoryError(null);

    debounceTimerRef.current = setTimeout(() => {
      void runCategorization(trimmed, amountStr);
    }, 700);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [title, isCategoryOverridden, isClearedForText, isFailedForText, useSubcategories]);

  // Cleanup active requests/timers on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (activeAbortRef.current) activeAbortRef.current.abort();
    };
  }, []);

  const triggerImmediateIfNoSuggestion = () => {
    const trimmed = title.trim();
    const normalized = normalizeCategorizationText(trimmed);
    if (
      isCategoryOverridden ||
      isClearedForText(trimmed) ||
      isFailedForText(trimmed) ||
      trimmed.length < 3
    ) {
      return;
    }
    if (
      inFlightTextRef.current === normalized ||
      lastFetchedTextRef.current === normalized
    ) {
      return;
    }
    if (!selectedCategoryId && !aiErrorInfo) {
      void runCategorization(trimmed, amountStr);
    }
  };

  const selectedCategory =
    activeCategories.find((c) => c.id === selectedCategoryId) || null;
  const selectedSubcategory =
    useSubcategories && selectedCategory && selectedSubcategoryId
      ? selectedCategory.subcategories.find(
          (s) => !s.isArchived && s.id === selectedSubcategoryId
        ) || null
      : null;

  const handleClearPrimaryCategory = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    reqSeqRef.current += 1;
    inFlightTextRef.current = null;
    setSelectedCategoryId(null);
    setSelectedSubcategoryId(null);
    setCategoryConfidence(null);
    setSubcategoryConfidence(null);
    setSuggestedNewSubcategory(null);
    setCategoryError(null);
    setAiErrorInfo(null);
    setFailedForText(null);
    setShowAiErrorDetails(false);
    setIsCategoryOverridden(false);
    const normalized = normalizeCategorizationText(title);
    setClearedForText(normalized || null);
    setCategorizeStatus('manual');
    setIsAddingSub(false);
    setNewSubLabel('');
    setSubCreateError(null);
  };

  const handleSelectPrimaryCategory = (cat: ExpenseCategory) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    inFlightTextRef.current = null;
    const isSame = selectedCategoryId === cat.id;
    setSelectedCategoryId(cat.id);
    if (!isSame) {
      setSelectedSubcategoryId(null);
      setSubcategoryConfidence(0);
    }
    setCategoryConfidence(1.0);
    setIsCategoryOverridden(true);
    setClearedForText(null);
    setFailedForText(null);
    setSuggestedNewSubcategory(null);
    setAiErrorInfo(null);
    setShowAiErrorDetails(false);
    setCategorizeStatus('suggested');
    setCategoryError(null);
    setIsAddingSub(false);
    setSubCreateError(null);

    const hasActiveSubs = cat.subcategories.some((s) => !s.isArchived);
    if (!useSubcategories || !hasActiveSubs) {
      setIsChangingCategory(false);
      setIsPickerEditMode(false);
    }
  };

  const handleSelectSubcategory = (subId: string) => {
    setSelectedSubcategoryId(subId);
    setSubcategoryConfidence(1.0);
    setIsCategoryOverridden(true);
    setClearedForText(null);
    setFailedForText(null);
    setSuggestedNewSubcategory(null);
    setAiErrorInfo(null);
    setShowAiErrorDetails(false);
    setCategorizeStatus('suggested');
    setCategoryError(null);
    setIsChangingCategory(false);
    setIsPickerEditMode(false);
  };

  const handleCreateSubcategory = async (labelToCreate: string) => {
    if (!selectedCategory) return;
    const cleaned = labelToCreate.trim().replace(/\s+/g, ' ').slice(0, 24).trim();
    if (!cleaned) {
      setSubCreateError('Enter a subcategory name.');
      return;
    }
    try {
      setIsCreatingSub(true);
      setSubCreateError(null);
      const created = await createSubcategory(selectedCategory.id, cleaned);
      setSelectedSubcategoryId(created.id);
      setSubcategoryConfidence(1.0);
      setIsCategoryOverridden(true);
      setClearedForText(null);
      setSuggestedNewSubcategory(null);
      setCategorizeStatus('suggested');
      setNewSubLabel('');
      setIsAddingSub(false);
      await (onCategoriesChanged || onSubcategoryCreated)?.();
    } catch (err) {
      setSubCreateError(getUserSafeErrorMessage(err));
    } finally {
      setIsCreatingSub(false);
    }
  };

  const handleInitiateRemovePrimary = async (cat: ExpenseCategory) => {
    if (cat.key === 'others') return;
    setRemoveModalError(null);
    const [expenseCount, rules] = await Promise.all([
      getCategoryExpenseCount(cat.id),
      getLearnedRules(),
    ]);
    const learnedRuleCount = rules.filter((r) => r.categoryId === cat.id).length;
    setPendingRemoval({
      kind: 'category',
      category: cat,
      expenseCount,
      learnedRuleCount,
    });
  };

  const handleInitiateRemoveSub = async (
    parentCat: ExpenseCategory,
    sub: ExpenseSubcategory
  ) => {
    setRemoveModalError(null);
    const [expenseCount, rules] = await Promise.all([
      getSubcategoryExpenseCount(sub.id),
      getLearnedRules(),
    ]);
    const learnedRuleCount = rules.filter((r) => r.subcategoryId === sub.id).length;
    setPendingRemoval({
      kind: 'subcategory',
      parentCategory: parentCat,
      subId: sub.id,
      subLabel: sub.label,
      isSystemDefault: sub.userId === null,
      expenseCount,
      learnedRuleCount,
    });
  };

  const handleConfirmRemoval = async (payload: CategoryDeleteConfirmPayload) => {
    if (!pendingRemoval) return;
    setIsRemovingCategory(true);
    setRemoveModalError(null);
    try {
      const movedExpenses = pendingRemoval.expenseCount > 0 && !payload.keepExistingOnExpenses;
      if (pendingRemoval.kind === 'category') {
        const wasSystem = pendingRemoval.category.userId === null;
        await removeOrHideCategory(
          pendingRemoval.category.id,
          payload.moveToTargetId || undefined,
          {
            keepExistingOnExpenses: payload.keepExistingOnExpenses,
            learnedRuleAction: payload.learnedRuleAction,
          }
        );
        if (selectedCategoryId === pendingRemoval.category.id) {
          setSelectedCategoryId(null);
          setSelectedSubcategoryId(null);
          setIsCategoryOverridden(false);
          setCategorizeStatus('manual');
        }
        setPendingRemoval(null);
        await (onCategoriesChanged || onSubcategoryCreated)?.();
        showToast?.(
          movedExpenses
            ? 'Expenses moved.'
            : wasSystem
            ? 'Category hidden.'
            : 'Category deleted.'
        );
      } else {
        const wasSystem = pendingRemoval.isSystemDefault;
        await removeSubcategory(pendingRemoval.subId, payload.moveToTargetId, {
          keepExistingOnExpenses: payload.keepExistingOnExpenses,
          learnedRuleAction: payload.learnedRuleAction,
        });
        if (selectedSubcategoryId === pendingRemoval.subId) {
          setSelectedSubcategoryId(null);
        }
        setPendingRemoval(null);
        await (onCategoriesChanged || onSubcategoryCreated)?.();
        showToast?.(
          movedExpenses
            ? 'Expenses moved.'
            : wasSystem
            ? 'Subcategory hidden.'
            : 'Subcategory deleted.'
        );
      }
    } catch (err) {
      setRemoveModalError(getUserSafeErrorMessage(err));
    } finally {
      setIsRemovingCategory(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    let isValid = true;
    if (!title.trim()) {
      setTitleError('Please enter what you bought.');
      isValid = false;
    }

    const numericAmount = parseFloat(amountStr);
    if (!amountStr.trim() || isNaN(numericAmount) || numericAmount <= 0) {
      setAmountError('Enter an amount greater than ₱0.');
      isValid = false;
    }

    if (!isValid) return;

    let finalCategory = selectedCategory;
    let finalSubcategory = selectedSubcategory;
    let finalCatConf = categoryConfidence;
    let finalSubConf = subcategoryConfidence;

    // If still debouncing/no suggestion yet on submit, run categorization once (unless cleared or failed for this exact text)
    if (
      !finalCategory &&
      title.trim().length >= 3 &&
      !isCategoryOverridden &&
      !isClearedForText(title) &&
      !isFailedForText(title) &&
      !aiErrorInfo
    ) {
      const normalized = normalizeCategorizationText(title);
      try {
        setCategorizeStatus('loading');
        inFlightTextRef.current = normalized;
        const res = await categorizeExpense({
          description: title.trim(),
          amountCentavos: pesosToCentavos(numericAmount),
        });
        if (res.aiFailed) {
          setFailedForText(normalized);
          setAiErrorInfo({
            code: res.errorCode || 'server_error',
            status: res.errorStatus,
            message: res.errorMessage || 'Could not reach AI service.',
          });
          setCategorizeStatus('manual');
        } else if (!res.needsManualPicker && res.categoryId) {
          lastFetchedTextRef.current = normalized;
          finalCategory = activeCategories.find((c) => c.id === res.categoryId) || null;
          if (finalCategory && useSubcategories && res.subcategoryId) {
            finalSubcategory =
              finalCategory.subcategories.find(
                (s) => !s.isArchived && s.id === res.subcategoryId
              ) || null;
          }
          finalCatConf = res.categoryConfidence;
          finalSubConf = res.subcategoryConfidence;
          setSelectedCategoryId(finalCategory?.id || null);
          setSelectedSubcategoryId(finalSubcategory?.id || null);
          setCategoryConfidence(finalCatConf);
          setSubcategoryConfidence(finalSubConf);
          setCategorizeStatus(finalCategory ? 'suggested' : 'manual');
        } else {
          lastFetchedTextRef.current = normalized;
          setCategorizeStatus('manual');
        }
      } catch {
        setFailedForText(normalized);
        setAiErrorInfo({
          code: 'server_error',
          message: 'Could not reach AI service.',
        });
        setCategorizeStatus('manual');
      } finally {
        inFlightTextRef.current = null;
      }
    }

    // If still uncategorized (e.g., cleared by user or AI unsure), default to Others and mark confirmed
    let savedAsUnselectedOthers = false;
    if (!finalCategory) {
      finalCategory =
        activeCategories.find((c) => c.key === 'others') ||
        categories.find((c) => c.key === 'others') ||
        DEFAULT_CATEGORIES[DEFAULT_CATEGORIES.length - 1];
      finalSubcategory = null;
      savedAsUnselectedOthers = true;
    }

    try {
      setIsLoading(true);
      setHasError(false);
      setTitleError(null);
      setAmountError(null);
      setCategoryError(null);
      setFeedbackMessage(null);

      const centavos = pesosToCentavos(numericAmount);
      await onExpenseAdded({
        title: title.trim(),
        amountCentavos: centavos,
        category: finalCategory.label,
        categoryId: finalCategory.id,
        subcategoryId: useSubcategories ? finalSubcategory?.id || null : null,
        subcategoryLabel: useSubcategories ? finalSubcategory?.label || null : null,
        categoryConfidence: savedAsUnselectedOthers ? null : finalCatConf,
        subcategoryConfidence: useSubcategories && !savedAsUnselectedOthers ? finalSubConf : null,
        categoryUserConfirmed: isCategoryOverridden || savedAsUnselectedOthers,
        date,
        account,
      });

      if (isCategoryOverridden) {
        await saveLearnedRule(
          title.trim(),
          finalCategory.id,
          useSubcategories ? finalSubcategory?.id || null : null
        );
      }

      // Reset form cleanly
      reqSeqRef.current += 1;
      inFlightTextRef.current = null;
      lastFetchedTextRef.current = null;
      setTitle('');
      setAmountStr('');
      setSelectedCategoryId(null);
      setSelectedSubcategoryId(null);
      setCategoryConfidence(null);
      setSubcategoryConfidence(null);
      setSuggestedNewSubcategory(null);
      setAiErrorInfo(null);
      setFailedForText(null);
      setShowAiErrorDetails(false);
      setCategorizeStatus('idle');
      setIsCategoryOverridden(false);
      setClearedForText(null);
      setIsChangingCategory(false);
      setIsPickerEditMode(false);
      setIsAddingSub(false);
      setNewSubLabel('');
      setFeedbackMessage('Expense added.');

      setTimeout(() => {
        setFeedbackMessage(null);
      }, 3500);
    } catch (err) {
      console.error('[Chestlist][AddExpenseForm]', err);
      setHasError(true);
      setFeedbackMessage(getUserSafeErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="chest-card p-5 sm:p-6 w-full">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-[var(--color-text)]">Add expense</h2>
          <p className="text-xs text-[var(--color-muted)]">
            Log daily spending with automatic category matching
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {/* Title input */}
        <div>
          <label
            htmlFor="expense-title"
            className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
          >
            What did you buy?
          </label>
          <div className="relative">
            <input
              id="expense-title"
              type="text"
              placeholder="e.g. Kare kare, Jeepney fare, Potato Corner, Milk tea..."
              value={title}
              aria-invalid={titleError ? 'true' : 'false'}
              aria-describedby={titleError ? 'expense-title-error' : undefined}
              onChange={(e) => {
                const val = e.target.value;
                const nextNormalized = normalizeCategorizationText(val);
                setTitle(val);
                if (val.trim()) {
                  setTitleError(null);
                  if (clearedForText !== null && nextNormalized !== clearedForText) {
                    setClearedForText(null);
                  }
                  if (failedForText !== null && nextNormalized !== failedForText) {
                    setFailedForText(null);
                    setAiErrorInfo(null);
                    setShowAiErrorDetails(false);
                  }
                  if (lastFetchedTextRef.current !== null && nextNormalized !== lastFetchedTextRef.current) {
                    lastFetchedTextRef.current = null;
                  }
                } else {
                  // Empty description -> category must be empty
                  if (debounceTimerRef.current) {
                    clearTimeout(debounceTimerRef.current);
                    debounceTimerRef.current = null;
                  }
                  if (activeAbortRef.current) {
                    activeAbortRef.current.abort();
                    activeAbortRef.current = null;
                  }
                  reqSeqRef.current += 1;
                  inFlightTextRef.current = null;
                  lastFetchedTextRef.current = null;
                  setSelectedCategoryId(null);
                  setSelectedSubcategoryId(null);
                  setCategoryConfidence(null);
                  setSubcategoryConfidence(null);
                  setSuggestedNewSubcategory(null);
                  setIsCategoryOverridden(false);
                  setClearedForText(null);
                  setAiErrorInfo(null);
                  setFailedForText(null);
                  setShowAiErrorDetails(false);
                  setCategorizeStatus('idle');
                }
                if (hasError) setHasError(false);
              }}
              onBlur={triggerImmediateIfNoSuggestion}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !selectedCategoryId &&
                  title.trim().length >= 3 &&
                  !isClearedForText(title) &&
                  !isFailedForText(title)
                ) {
                  e.preventDefault();
                  const normalized = normalizeCategorizationText(title);
                  if (
                    inFlightTextRef.current !== normalized &&
                    lastFetchedTextRef.current !== normalized
                  ) {
                    void runCategorization(title, amountStr);
                  }
                }
              }}
              className={`chest-input w-full px-3.5 py-2.5 min-h-[42px] text-sm ${
                titleError ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
              }`}
            />
          </div>
          {titleError && (
            <p
              id="expense-title-error"
              className="mt-1.5 text-xs text-[var(--color-danger)] flex items-center gap-1 font-medium animate-in fade-in"
              role="alert"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{titleError}</span>
            </p>
          )}

          {/* AI error line with Retry and dev-only Details link */}
          {aiErrorInfo && !isCategoryOverridden && !isClearedForText(title) && (
            <div className="mt-1.5 space-y-1 animate-in fade-in" role="status" aria-live="polite">
              <p className="text-xs text-[var(--color-muted)] flex flex-wrap items-center gap-2">
                <span>
                  {aiErrorInfo.code === 'quota_exceeded' || aiErrorInfo.status === 429
                    ? 'AI is busy right now. Pick a category below.'
                    : aiErrorInfo.code === 'missing_api_key'
                      ? 'Pick a category below (add GEMINI_API_KEY in .env for AI on custom terms).'
                      : 'Could not reach AI right now. Pick a category below.'}
                </span>
                <button
                  type="button"
                  onClick={() => void runCategorization(title, amountStr, true)}
                  className="font-semibold text-[var(--c-primary-ink)] hover:underline cursor-pointer py-0.5 px-1"
                >
                  Retry
                </button>
                {import.meta.env.DEV && (
                  <button
                    type="button"
                    onClick={() => setShowAiErrorDetails((prev) => !prev)}
                    className="font-medium text-[var(--color-muted)] hover:text-[var(--color-text)] underline cursor-pointer py-0.5 px-1"
                  >
                    Details
                  </button>
                )}
              </p>
              {import.meta.env.DEV && showAiErrorDetails && (
                <p className="text-[12px] font-mono text-[var(--color-muted)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[8px] px-2.5 py-1">
                  {aiErrorInfo.code}
                  {typeof aiErrorInfo.status === 'number' && aiErrorInfo.status > 0
                    ? ` (HTTP ${aiErrorInfo.status})`
                    : ''}
                  {aiErrorInfo.message ? ` — ${aiErrorInfo.message}` : ''}
                </p>
              )}
            </div>
          )}

          {/* Category suggestion pill / skeleton with sparkle icon / Clear & Change link */}
          <div
            className="flex flex-wrap items-center gap-2 mt-2.5 min-h-[32px]"
            aria-live="polite"
            aria-atomic="false"
          >
            <span className="text-xs text-[var(--color-muted)]">Category:</span>

            {categorizeStatus === 'loading' && !isCategoryOverridden ? (
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-200/80 animate-pulse"
                role="status"
                aria-label="Suggesting category"
              >
                <Sparkles className="w-3 h-3 text-[var(--c-primary-ink)]" aria-hidden="true" />
                <span className="inline-block h-3 w-24 rounded-full bg-slate-300/70" />
              </span>
            ) : selectedCategory ? (
              <div
                key={`${selectedCategory.id}-${selectedSubcategory?.id || 'none'}-${isCategoryOverridden}`}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full text-xs font-semibold shadow-xs border border-black/10 animate-suggestion-pop"
                style={{
                  backgroundColor: selectedCategory.color,
                  color: '#2B1C20',
                }}
              >
                {!isCategoryOverridden && <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />}
                <span>
                  {isCategoryOverridden ? '' : 'Suggested: '}
                  {selectedCategory.icon} {selectedCategory.label}
                  {useSubcategories && selectedSubcategory
                    ? ` › ${selectedSubcategory.label}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={handleClearPrimaryCategory}
                  aria-label="Clear category"
                  title="Clear category"
                  className="ml-0.5 w-6 h-6 rounded-full inline-flex items-center justify-center hover:bg-black/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <span className="text-xs text-[var(--color-muted)] italic">
                {categorizeStatus === 'manual'
                  ? 'Not sure yet — pick below'
                  : 'Will suggest as you type'}
              </span>
            )}

            <button
              type="button"
              aria-expanded={isChangingCategory}
              onClick={() => {
                const nextOpen = !isChangingCategory;
                setIsChangingCategory(nextOpen);
                if (!nextOpen) setIsPickerEditMode(false);
                setCategoryError(null);
              }}
              className="text-xs font-semibold text-[var(--c-primary-ink)] hover:underline cursor-pointer px-1.5 py-1 rounded-[8px]"
            >
              {isChangingCategory
                ? 'Done'
                : selectedCategory
                ? 'Change'
                : 'Pick category'}
            </button>
          </div>

          {/* Suggested new subcategory tappable pill (never auto-created) */}
          {useSubcategories &&
            selectedCategory &&
            !selectedSubcategory &&
            suggestedNewSubcategory && (
              <div className="mt-2">
                <button
                  type="button"
                  disabled={isCreatingSub}
                  onClick={() => void handleCreateSubcategory(suggestedNewSubcategory)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full text-xs font-semibold border border-dashed border-[var(--color-primary)] bg-[var(--color-container)]/35 hover:bg-[var(--color-container)]/65 text-[#2B1C20] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--c-primary-ink)]" aria-hidden="true" />
                  <span>
                    Add &lsquo;{suggestedNewSubcategory}&rsquo; under {selectedCategory.label}?
                  </span>
                </button>
              </div>
            )}

          {categoryError && (
            <p className="mt-1.5 text-xs text-[var(--color-danger)] flex items-center gap-1 font-medium animate-in fade-in" role="alert">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{categoryError}</span>
            </p>
          )}

          {/* Manual Primary + Subcategory Picker */}
          {isChangingCategory && (
            <div className="mt-2.5 p-3.5 rounded-[14px] bg-[var(--color-container)]/25 border border-[var(--color-border)] animate-in fade-in duration-150 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--color-text)]">
                  Primary category
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-pressed={isPickerEditMode}
                    onClick={() => setIsPickerEditMode(!isPickerEditMode)}
                    className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 min-h-[30px] rounded-[8px] border transition-colors cursor-pointer ${
                      isPickerEditMode
                        ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
                        : 'bg-white text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-primary)]/60'
                    }`}
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                    <span>{isPickerEditMode ? 'Editing' : 'Edit'}</span>
                  </button>
                  {onOpenManageCategories && (
                    <button
                      type="button"
                      onClick={onOpenManageCategories}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--c-primary-ink)] hover:underline cursor-pointer py-1 px-1"
                    >
                      <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                      <span>Manage categories</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeCategories.map((cat) => {
                  const isSelected = selectedCategoryId === cat.id;
                  const canRemoveOrHide = cat.key !== 'others';
                  const isSystemDefault = cat.userId === null;
                  return (
                    <div
                      key={cat.id}
                      className={`rounded-full text-xs font-semibold transition-[box-shadow,opacity,border-color] border inline-flex items-center ${
                        isSelected
                          ? 'ring-2 ring-[var(--color-primary)] shadow-xs border-black/20'
                          : 'opacity-90 hover:opacity-100 border-black/10'
                      }`}
                      style={{
                        backgroundColor: cat.color,
                        color: '#2B1C20',
                      }}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleSelectPrimaryCategory(cat)}
                        className={`py-1.5 min-h-[34px] inline-flex items-center gap-1 cursor-pointer ${
                          isPickerEditMode && canRemoveOrHide ? 'pl-2.5 pr-1.5' : 'px-3'
                        }`}
                      >
                        <span aria-hidden="true">{cat.icon}</span>
                        <span>{cat.label}</span>
                      </button>
                      {isPickerEditMode && canRemoveOrHide && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleInitiateRemovePrimary(cat);
                          }}
                          aria-label={isSystemDefault ? `Hide ${cat.label}` : `Delete ${cat.label}`}
                          title={isSystemDefault ? `Hide ${cat.label}` : `Delete ${cat.label}`}
                          className="pr-2.5 pl-1.5 py-1.5 min-h-[34px] rounded-r-full text-[var(--color-danger)] hover:bg-black/10 transition-colors cursor-pointer inline-flex items-center"
                        >
                          {isSystemDefault ? (
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Subcategories for selected primary category */}
              {useSubcategories && selectedCategory && (
                <div className="pt-2.5 border-t border-[var(--color-border)]/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--color-text)]">
                      Subcategory ({selectedCategory.label})
                    </span>
                    {selectedSubcategoryId && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSubcategoryId(null);
                          setSubcategoryConfidence(0);
                          setIsCategoryOverridden(true);
                        }}
                        className="text-xs text-[var(--color-muted)] hover:underline cursor-pointer py-0.5 px-1"
                      >
                        Clear subcategory
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {selectedCategory.subcategories
                      .filter((s) => !s.isArchived)
                      .map((sub) => {
                        const isSubSelected = selectedSubcategoryId === sub.id;
                        const isSystemSub = sub.userId === null;
                        return (
                          <div
                            key={sub.id}
                            className={`rounded-full text-xs font-medium transition-colors border inline-flex items-center ${
                              isSubSelected
                                ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)] shadow-xs'
                                : 'bg-white text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-primary)]/60'
                            }`}
                          >
                            <button
                              type="button"
                              aria-pressed={isSubSelected}
                              onClick={() => handleSelectSubcategory(sub.id)}
                              className={`py-1.5 min-h-[34px] cursor-pointer ${
                                isPickerEditMode ? 'pl-2.5 pr-1.5' : 'px-3'
                              }`}
                            >
                              {sub.label}
                            </button>
                            {isPickerEditMode && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleInitiateRemoveSub(selectedCategory, sub);
                                }}
                                aria-label={isSystemSub ? `Hide ${sub.label}` : `Delete ${sub.label}`}
                                title={isSystemSub ? `Hide ${sub.label}` : `Delete ${sub.label}`}
                                className={`pr-2.5 pl-1.5 py-1.5 min-h-[34px] rounded-r-full transition-colors cursor-pointer inline-flex items-center ${
                                  isSubSelected
                                    ? 'text-white/90 hover:bg-white/20'
                                    : 'text-[var(--color-danger)] hover:bg-rose-50'
                                }`}
                              >
                                {isSystemSub ? (
                                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}

                    {!isAddingSub && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingSub(true);
                          setSubCreateError(null);
                        }}
                        className="px-3 py-1.5 min-h-[34px] rounded-full text-xs font-semibold border border-dashed border-[var(--color-primary)] text-[var(--c-primary-ink)] bg-white hover:bg-[var(--color-container)]/30 transition-colors inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add subcategory</span>
                      </button>
                    )}
                  </div>

                  {isAddingSub && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label htmlFor="new-subcategory-input" className="sr-only">
                        New subcategory name
                      </label>
                      <input
                        id="new-subcategory-input"
                        type="text"
                        value={newSubLabel}
                        onChange={(e) => {
                          setNewSubLabel(e.target.value);
                          setSubCreateError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleCreateSubcategory(newSubLabel);
                          }
                        }}
                        maxLength={24}
                        placeholder="New subcategory (max 24 chars)..."
                        className="chest-input flex-1 min-w-[160px] px-2.5 py-1.5 min-h-[36px] text-xs"
                        autoFocus
                      />
                      <button
                        type="button"
                        disabled={isCreatingSub || !newSubLabel.trim()}
                        onClick={() => void handleCreateSubcategory(newSubLabel)}
                        className="px-3 py-1.5 min-h-[36px] rounded-[10px] bg-[var(--color-primary)] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isCreatingSub ? 'Adding...' : 'Add'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingSub(false);
                          setNewSubLabel('');
                          setSubCreateError(null);
                        }}
                        className="text-xs text-[var(--color-muted)] hover:underline cursor-pointer px-1.5 py-1"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {subCreateError && (
                    <p className="text-xs text-[var(--color-danger)] font-medium" role="alert">
                      {subCreateError}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Amount & Date inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="expense-amount"
              className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
            >
              Amount (PHP)
            </label>
            <div className="relative">
              <span
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-[var(--color-muted)] tabular-numbers"
                aria-hidden="true"
              >
                ₱
              </span>
              <input
                id="expense-amount"
                type="number"
                inputMode="decimal"
                step="any"
                min="1"
                placeholder="0.00"
                value={amountStr}
                aria-invalid={amountError ? 'true' : 'false'}
                aria-describedby={amountError ? 'expense-amount-error' : undefined}
                onFocus={triggerImmediateIfNoSuggestion}
                onChange={(e) => {
                  const val = e.target.value;
                  setAmountStr(val);
                  const num = parseFloat(val);
                  if (!isNaN(num) && num > 0) {
                    setAmountError(null);
                  }
                }}
                className={`chest-input w-full pl-8 pr-3.5 py-2.5 min-h-[42px] text-sm tabular-numbers font-medium ${
                  amountError ? 'border-[var(--color-danger)] focus:border-[var(--color-danger)]' : ''
                }`}
              />
            </div>
            {amountError && (
              <p
                id="expense-amount-error"
                className="mt-1.5 text-xs text-[var(--color-danger)] flex items-center gap-1 font-medium animate-in fade-in"
                role="alert"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{amountError}</span>
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="expense-date"
              className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
            >
              Date
            </label>
            <input
              id="expense-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="chest-input w-full px-3.5 py-2.5 min-h-[42px] text-sm"
            />
          </div>
        </div>

        {/* Account selector */}
        <div>
          <label
            htmlFor="expense-account"
            className="block text-xs font-semibold text-[var(--color-text)] mb-1.5"
          >
            Paid via account
          </label>
          <select
            id="expense-account"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            className="chest-input w-full px-3.5 py-2.5 min-h-[42px] text-sm cursor-pointer"
          >
            {activeAccounts.length > 0 ? (
              activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.name}>
                  {acc.name} ({fromDbAccountType(acc.type)})
                </option>
              ))
            ) : (
              <>
                <option value="GCash">GCash (E-wallet)</option>
                <option value="Maya">Maya (E-wallet)</option>
                <option value="BPI Savings">BPI Savings (Bank)</option>
                <option value="Cash">Cash (Cash stash)</option>
              </>
            )}
          </select>
        </div>

        {/* Action Button & Feedback */}
        <div className="pt-1 space-y-2">
          <button
            type="submit"
            disabled={isLoading || !title.trim() || !amountStr}
            className="chest-button-primary w-full py-3 px-4 min-h-[44px] font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Saving expense...</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                <span>Add expense</span>
              </>
            )}
          </button>
          <p className="text-[12px] text-[var(--color-muted)] text-center">
            {CATEGORY_PRIVACY_TEXT}
          </p>
        </div>

        {feedbackMessage && (
          <div
            role={hasError ? 'alert' : 'status'}
            aria-live={hasError ? 'assertive' : 'polite'}
            className={`p-3 rounded-[12px] text-xs flex items-center justify-between gap-2 transition-colors ${
              hasError
                ? 'bg-rose-50 border border-rose-200 text-rose-900'
                : 'bg-emerald-50 border border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {hasError ? (
                <AlertCircle className="w-4 h-4 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
              ) : (
                <Check className="w-4 h-4 text-[var(--c-secondary-ink)] shrink-0" aria-hidden="true" />
              )}
              <span className="font-medium">{feedbackMessage}</span>
            </div>

            {hasError && (
              <button
                type="button"
                onClick={() => handleSubmit()}
                className="px-3 py-1.5 min-h-[34px] rounded-[8px] bg-[var(--color-danger)] text-white font-medium hover:bg-[var(--color-danger-hover)] transition-colors cursor-pointer shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        )}
      </form>

      <CategoryDeleteModal
        pending={pendingRemoval}
        activeCategories={activeCategories}
        isSubmitting={isRemovingCategory}
        errorMsg={removeModalError}
        onCancel={() => {
          setPendingRemoval(null);
          setRemoveModalError(null);
        }}
        onConfirm={handleConfirmRemoval}
      />
    </div>
  );
};
