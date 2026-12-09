import { describe, expect, it } from 'vitest';
import { classifyExpenseLocally, type CategorizerCategoryInput } from '../../../src/domain/categorizer';

const SAMPLE_CATEGORIES: CategorizerCategoryInput[] = [
  {
    key: 'food',
    label: 'Food',
    subcategories: [
      { key: 'beverages', label: 'Beverages' },
      { key: 'eating_out', label: 'Eating out' },
      { key: 'groceries', label: 'Groceries' },
    ],
  },
  {
    key: 'transport',
    label: 'Transport',
    subcategories: [
      { key: 'motor_taxi', label: 'Motor taxi' },
      { key: 'grab_taxi', label: 'Grab / Taxi' },
      { key: 'jeep', label: 'Jeep' },
    ],
  },
  {
    key: 'education',
    label: 'Education',
    subcategories: [
      { key: 'printing', label: 'Printing' },
      { key: 'school_supplies', label: 'School supplies' },
    ],
  },
  {
    key: 'bills',
    label: 'Bills',
    subcategories: [{ key: 'load', label: 'Load' }],
  },
  {
    key: 'health',
    label: 'Health',
    subcategories: [{ key: 'medicine', label: 'Medicine' }],
  },
  {
    key: 'others',
    label: 'Others',
    subcategories: [],
  },
];

describe('Domain: Local Philippine Student Expense Categorizer', () => {
  it('classifies Filipino food, drinks, ride-hailing, school, bills, and medicine with subcategories', () => {
    expect(
      classifyExpenseLocally({ description: 'Jollibee Chickenjoy', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'food', subcategoryKey: 'eating_out' });

    expect(
      classifyExpenseLocally({ description: 'Iced coffee Zus', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'food', subcategoryKey: 'beverages' });

    expect(
      classifyExpenseLocally({ description: 'Angkas papuntang school', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'transport', subcategoryKey: 'motor_taxi' });

    expect(
      classifyExpenseLocally({ description: 'Grab Car going home', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'transport', subcategoryKey: 'grab_taxi' });

    expect(
      classifyExpenseLocally({ description: 'Photocopy handouts', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'education', subcategoryKey: 'printing' });

    expect(
      classifyExpenseLocally({ description: 'Globe prepaid load', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'bills', subcategoryKey: 'load' });

    expect(
      classifyExpenseLocally({ description: 'Mercury Drug Biogesic', categories: SAMPLE_CATEGORIES })
    ).toMatchObject({ categoryKey: 'health', subcategoryKey: 'medicine' });
  });

  it('respects useSubcategories=false and returns null on unrecognized custom text', () => {
    const noSub = classifyExpenseLocally({
      description: 'Angkas ride',
      useSubcategories: false,
      categories: SAMPLE_CATEGORIES,
    });
    expect(noSub?.categoryKey).toBe('transport');
    expect(noSub?.subcategoryKey).toBeNull();

    const unknown = classifyExpenseLocally({
      description: 'Xyzzy mystery item',
      categories: SAMPLE_CATEGORIES,
    });
    expect(unknown).toBeNull();
  });
});
