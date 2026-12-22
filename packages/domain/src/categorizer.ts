/**
 * Pure local Philippine student expense categorizer.
 * Zero I/O — acts as an instant resilient fallback whenever Gemini AI is not configured,
 * offline, or rate-limited, while respecting the user's actual active category/subcategory keys.
 */

export interface CategorizerSubcategoryInput {
  key: string;
  label: string;
}

export interface CategorizerCategoryInput {
  key: string;
  label: string;
  subcategories?: CategorizerSubcategoryInput[];
}

export interface LocalCategorizationMatch {
  categoryKey: string;
  categoryConfidence: number;
  subcategoryKey: string | null;
  subcategoryConfidence: number;
}

interface KeywordRule {
  categoryKey: string;
  subcategoryKey?: string;
  confidence: number;
  patterns: RegExp[];
}

const KEYWORD_RULES: readonly KeywordRule[] = [
  // Transport — Ride-hailing & Commute (Philippines)
  {
    categoryKey: 'transport',
    subcategoryKey: 'motor_taxi',
    confidence: 0.94,
    patterns: [/\b(angkas|joyride|move\s*it|habal)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'grab_taxi',
    confidence: 0.93,
    patterns: [/\b(grab\s*(car|taxi|ride)|indrive|in\s*drive|taxi|cab|uber|lalamove)\b/i, /\bgrab\b(?!\s*food)/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'mrt_lrt',
    confidence: 0.92,
    patterns: [/\b(mrt|lrt|pnr|train\s*fare)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'beep_card',
    confidence: 0.92,
    patterns: [/\b(beep\s*card|beep\s*load|beep\s*reload)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'jeep',
    confidence: 0.92,
    patterns: [/\b(jeep|jeepney|e-?jeep|uv\s*express|fx\s*fare|pamasahe)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'tricycle',
    confidence: 0.92,
    patterns: [/\b(tricycle|trike|pedicab|padyak)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'e_trike',
    confidence: 0.9,
    patterns: [/\b(e-?trike|etrike)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'bus',
    confidence: 0.9,
    patterns: [/\b(bus\s*fare|p2p\s*bus|carousel|city\s*bus|provincial\s*bus)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'gas',
    confidence: 0.9,
    patterns: [/\b(gasoline|petron|shell|caltex|unioil|fuel|gas\s*up)\b/i],
  },
  {
    categoryKey: 'transport',
    subcategoryKey: 'parking',
    confidence: 0.9,
    patterns: [/\b(parking|toll|autosweep|easytrip|slex|nlex)\b/i],
  },

  // Food & Drinks (Philippines + Student staples)
  {
    categoryKey: 'food',
    subcategoryKey: 'beverages',
    confidence: 0.92,
    patterns: [
      /\b(coffee|kape|iced\s*coffee|latte|matcha|starbucks|sbux|zus|pickup\s*coffee|bo'?s\s*coffee|tim\s*hortons|dunkin\s*coffee|milk\s*tea|milktea|coco|macao|gong\s*cha|chatime|tiger\s*sugar|boba|frappe|smoothie|juice|coke|soda|water\s*refill|mineral\s*water)\b/i,
    ],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'groceries',
    confidence: 0.92,
    patterns: [
      /\b(grocer(y|ies)|supermarket|puregold|sm\s*hypermarket|robinsons\s*supermarket|savemore|landers|s&r|alfamart|dali|palengke|wet\s*market|bigas|rice\s*sack|eggs|bread)\b/i,
    ],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'breakfast',
    confidence: 0.88,
    patterns: [/\b(breakfast|almusal|agahan|tapsilog|tosilog|longsilog|bangsilog|silog|pandesal|taho|champorado|pancake)\b/i],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'lunch',
    confidence: 0.88,
    patterns: [/\b(lunch|tanghalian|baon|carinderia|karinderya|canteen|ulam)\b/i],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'dinner',
    confidence: 0.88,
    patterns: [/\b(dinner|hapunan|samgyup|samgyupsal|unli\s*wings|ramen|hotpot)\b/i],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'midnight_snack',
    confidence: 0.88,
    patterns: [/\b(midnight\s*snack|late[\s-]*night\s*snack|midnight\s*(food|kain|merienda))\b/i],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'merienda',
    confidence: 0.88,
    patterns: [
      /\b(merienda|snack|snacks|turon|banana\s*cue|kwek|fishball|kikiam|siomai|siopao|empanada|ensaymada|donut|krispy\s*kreme|j\.?co|mister\s*donut|chips|biscuit|pan\s*de\s*manila|bakery|goldilocks|red\s*ribbon)\b/i,
    ],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'cravings',
    confidence: 0.85,
    patterns: [/\b(craving|cravings|ice\s*cream|cake|brownie|cookie|dessert|halo-?halo|fries|takoyaki|chocolates?)\b/i],
  },
  {
    categoryKey: 'food',
    subcategoryKey: 'eating_out',
    confidence: 0.92,
    patterns: [
      /\b(jollibee|mcdo|mcdonald'?s|kfc|chowking|mang\s*inasal|greenwich|burger\s*king|wendy'?s|popeyes|bonchon|tokyo\s*tokyo|shakeys|yellow\s*cab|pizza\s*hut|domino'?s|angel'?s\s*pizza|grab\s*food|grabfood|foodpanda|food\s*panda|chickenjoy|sisig|adobo|sinigang|lechon|burger|pizza|pasta|shawarma|dimsum|meal|food|kain|restaurant|cafe|7-?eleven|711|ministop|uncle\s*john)\b/i,
    ],
  },

  // Education / School
  {
    categoryKey: 'education',
    subcategoryKey: 'printing',
    confidence: 0.93,
    patterns: [/\b(print|printing|photocopy|xerox|binding|ring\s*bind|laminate|scan|handout|reviewer)\b/i],
  },
  {
    categoryKey: 'education',
    subcategoryKey: 'tuition',
    confidence: 0.94,
    patterns: [/\b(tuition|enrollment|misc\s*fee|school\s*fee|matriculation|exam\s*permit)\b/i],
  },
  {
    categoryKey: 'education',
    subcategoryKey: 'thesis',
    confidence: 0.93,
    patterns: [/\b(thesis|capstone|research\s*paper|defense)\b/i],
  },
  {
    categoryKey: 'education',
    subcategoryKey: 'textbooks',
    confidence: 0.9,
    patterns: [/\b(textbook|textbooks|workbook|module|coursepack|manual)\b/i],
  },
  {
    categoryKey: 'education',
    subcategoryKey: 'projects',
    confidence: 0.87,
    patterns: [/\b(school\s*project|group\s*project|project\s*materials|ambagan\s*sa\s*project)\b/i],
  },
  {
    categoryKey: 'education',
    subcategoryKey: 'school_supplies',
    confidence: 0.9,
    patterns: [
      /\b(national\s*book\s*store|nbs|notebook|ballpen|pen|pencil|highlighter|folder|bond\s*paper|yellow\s*pad|index\s*card|index\s*tab|calculator|ruler|stationery|school\s*suppl(y|ies)|id\s*lace)\b/i,
    ],
  },

  // Bills & Utilities
  {
    categoryKey: 'bills',
    subcategoryKey: 'load',
    confidence: 0.94,
    patterns: [/\b(load|prepaid|promo|globe|smart|tnt|tm|dito|gomo|sun\s*cellular|data\s*promo|magic\s*data)\b/i],
  },
  {
    categoryKey: 'bills',
    subcategoryKey: 'internet',
    confidence: 0.93,
    patterns: [/\b(internet|wifi|wi-?fi|pldt|converge|globe\s*fiber|sky\s*fiber|broadband)\b/i],
  },
  {
    categoryKey: 'bills',
    subcategoryKey: 'electricity',
    confidence: 0.94,
    patterns: [/\b(meralco|electric|electricity|kuryente|power\s*bill)\b/i],
  },
  {
    categoryKey: 'bills',
    subcategoryKey: 'water',
    confidence: 0.92,
    patterns: [/\b(maynilad|manila\s*water|water\s*bill|tubig\s*bill)\b/i],
  },
  {
    categoryKey: 'bills',
    subcategoryKey: 'rent',
    confidence: 0.93,
    patterns: [/\b(rent|renta|dorm|bedspace|condo\s*rent|apartment|boarding\s*house|upa)\b/i],
  },

  // Health
  {
    categoryKey: 'health',
    subcategoryKey: 'medicine',
    confidence: 0.93,
    patterns: [/\b(mercury\s*drug|southstar|generika|tgp|pharmacy|botika|medicine|gamot|biogesic|neozep|paracetamol|ibuprofen|alaxan|kremil|antibiotic|cough\s*syrup)\b/i],
  },
  {
    categoryKey: 'health',
    subcategoryKey: 'vitamins',
    confidence: 0.92,
    patterns: [/\b(vitamin|vitamins|berocca|enervon|stresstabs|poten-?cee|centrum|supplement|fish\s*oil)\b/i],
  },
  {
    categoryKey: 'health',
    subcategoryKey: 'clinic_hospital',
    confidence: 0.93,
    patterns: [/\b(clinic|hospital|doctor|check-?up|lab\s*test|xray|x-ray|derma|consultation)\b/i],
  },
  {
    categoryKey: 'health',
    subcategoryKey: 'dental',
    confidence: 0.93,
    patterns: [/\b(dentist|dental|braces|ortho|cleaning\s*teeth|pasta\s*ngipin)\b/i],
  },
  {
    categoryKey: 'health',
    subcategoryKey: 'hygiene',
    confidence: 0.88,
    patterns: [/\b(napkin|pad|pads|tampon|pantyliner|alcohol|sanitizer|face\s*mask|floss|mouthwash|deodorant)\b/i],
  },

  // Beauty
  {
    categoryKey: 'beauty',
    subcategoryKey: 'skincare',
    confidence: 0.92,
    patterns: [/\b(skincare|sunscreen|cleanser|moisturizer|serum|toner|cetaphil|celeteque|cosrx|garnier|facial\s*wash|micellar|sheet\s*mask)\b/i],
  },
  {
    categoryKey: 'beauty',
    subcategoryKey: 'cosmetics',
    confidence: 0.91,
    patterns: [/\b(makeup|cosmetic|lip\s*tint|lipstick|blush|mascara|concealer|foundation|powder|eyebrow|sunnies|blk|issy|vice\s*cosmetics|happy\s*skin|watsons)\b/i],
  },
  {
    categoryKey: 'beauty',
    subcategoryKey: 'salon',
    confidence: 0.92,
    patterns: [/\b(salon|haircut|gupit|barber|manicure|pedicure|nails|lash|eyelash|brow|hair\s*color|rebond|spa|massage)\b/i],
  },

  // Household
  {
    categoryKey: 'household',
    subcategoryKey: 'laundry',
    confidence: 0.93,
    patterns: [/\b(laundry|laba|labada|detergent|fabcon|downy|ariel|breeze|surf)\b/i],
  },
  {
    categoryKey: 'household',
    subcategoryKey: 'toiletries',
    confidence: 0.9,
    patterns: [/\b(shampoo|conditioner|soap|sabon|toothpaste|toothbrush|tissue|toilet\s*paper|body\s*wash|lotion)\b/i],
  },
  {
    categoryKey: 'household',
    subcategoryKey: 'dues',
    confidence: 0.88,
    patterns: [/\b(assoc\s*dues|condo\s*dues|hoa\s*dues)\b/i],
  },
  {
    categoryKey: 'household',
    subcategoryKey: 'repairs',
    confidence: 0.86,
    patterns: [/\b(repair|hardware|ace\s*hardware|mr\.?\s*diy|lightbulb|extension\s*cord)\b/i],
  },

  // Apparel / Shopping
  {
    categoryKey: 'apparel',
    subcategoryKey: 'shoes',
    confidence: 0.91,
    patterns: [/\b(shoes|sneakers|sandals|slippers|tsinelas|nike|adidas|converse|crocs|heels|loafers)\b/i],
  },
  {
    categoryKey: 'apparel',
    subcategoryKey: 'accessories',
    confidence: 0.88,
    patterns: [/\b(bag|tote|backpack|wallet|watch|earrings|necklace|bracelet|sunglasses|cap|umbrella|payong)\b/i],
  },
  {
    categoryKey: 'apparel',
    subcategoryKey: 'clothing',
    confidence: 0.88,
    patterns: [/\b(shirt|t-?shirt|blouse|dress|jeans|pants|shorts|jacket|hoodie|skirt|socks|underwear|uniform|uniqlo|h&m|zara|penshoppe|bench|ukay|shein|shopee|lazada|tiktok\s*shop)\b/i],
  },

  // Culture & Subscriptions
  {
    categoryKey: 'culture',
    subcategoryKey: 'apps_subscriptions',
    confidence: 0.93,
    patterns: [/\b(netflix|spotify|youtube\s*premium|disney\+?|icloud|google\s*one|canva|chatgpt|notion|apple\s*music|subscription|app\s*store|play\s*store)\b/i],
  },
  {
    categoryKey: 'culture',
    subcategoryKey: 'movies',
    confidence: 0.91,
    patterns: [/\b(cinema|movie|sine|sm\s*cinema|imax|popcorn)\b/i],
  },
  {
    categoryKey: 'culture',
    subcategoryKey: 'games',
    confidence: 0.9,
    patterns: [/\b(steam|valorant|mlbb|mobile\s*legends|genshin|robux|codm|top\s*up|game|gaming|nintendo|playstation)\b/i],
  },
  {
    categoryKey: 'culture',
    subcategoryKey: 'books',
    confidence: 0.89,
    patterns: [/\b(fully\s*booked|kindle|novel|manga|book\s*fair|ebook)\b/i],
  },
  {
    categoryKey: 'culture',
    subcategoryKey: 'events',
    confidence: 0.9,
    patterns: [/\b(concert|gig|museum|exhibit|ticketnet|sm\s*tickets|photobooth)\b/i],
  },

  // Pets
  {
    categoryKey: 'pets',
    subcategoryKey: 'pet_food',
    confidence: 0.94,
    patterns: [/\b(dog\s*food|cat\s*food|pet\s*food|whiskas|pedigree|aozi|cat\s*litter|pet\s*treats)\b/i],
  },
  {
    categoryKey: 'pets',
    subcategoryKey: 'vet',
    confidence: 0.92,
    patterns: [/\b(vet|veterinary|pet\s*vaccine|anti-?rabies|deworm)\b/i],
  },
  {
    categoryKey: 'pets',
    subcategoryKey: 'grooming',
    confidence: 0.9,
    patterns: [/\b(pet\s*groom|dog\s*groom|cat\s*groom)\b/i],
  },

  // Social Life
  {
    categoryKey: 'social_life',
    subcategoryKey: 'treats',
    confidence: 0.9,
    patterns: [/\b(libre|treat\s*for|pasalubong)\b/i],
  },
  {
    categoryKey: 'social_life',
    subcategoryKey: 'org_fellowship',
    confidence: 0.9,
    patterns: [/\b(org\s*fee|org\s*shirt|fellowship|student\s*council|club\s*fee|ambagan)\b/i],
  },
  {
    categoryKey: 'social_life',
    subcategoryKey: 'dates',
    confidence: 0.87,
    patterns: [/\b(date\s*night|anniversary|monthsary)\b/i],
  },
  {
    categoryKey: 'social_life',
    subcategoryKey: 'friends',
    confidence: 0.84,
    patterns: [/\b(barkada|hangout|gala|outing|karaoke|ktv)\b/i],
  },

  // Gift
  {
    categoryKey: 'gift',
    subcategoryKey: 'birthday',
    confidence: 0.92,
    patterns: [/\b(birthday\s*gift|bday\s*gift|birthday\s*present|bday\s*cake)\b/i],
  },
  {
    categoryKey: 'gift',
    subcategoryKey: 'holiday',
    confidence: 0.9,
    patterns: [/\b(christmas\s*gift|exchange\s*gift|monito|monita|aguinaldo|valentines?\s*gift)\b/i],
  },
  {
    categoryKey: 'gift',
    subcategoryKey: 'other_gifts',
    confidence: 0.9,
    patterns: [/\b(regalo|gift|present|bouquet|flowers)\b/i],
  },
];

/**
 * Matches a personal expense description/merchant against Philippine student keyword rules
 * constrained strictly to the user's active categories and subcategories.
 */
export function classifyExpenseLocally(input: {
  description: string;
  merchant?: string | null;
  useSubcategories?: boolean;
  categories: readonly CategorizerCategoryInput[];
}): LocalCategorizationMatch | null {
  const combined = `${input.description || ''} ${input.merchant || ''}`.trim();
  if (!combined || input.categories.length === 0) return null;

  const findCategory = (key: string) =>
    input.categories.find(
      (c) => c.key.toLowerCase() === key.toLowerCase() || c.label.toLowerCase() === key.toLowerCase()
    );

  for (const rule of KEYWORD_RULES) {
    if (!rule.patterns.some((re) => re.test(combined))) continue;
    const matchedCat = findCategory(rule.categoryKey);
    if (!matchedCat) continue;

    let matchedSubKey: string | null = null;
    let subConf = 0;

    if (input.useSubcategories !== false && rule.subcategoryKey && matchedCat.subcategories?.length) {
      const matchedSub = matchedCat.subcategories.find(
        (s) =>
          s.key.toLowerCase() === rule.subcategoryKey?.toLowerCase() ||
          s.label.toLowerCase() === rule.subcategoryKey?.toLowerCase()
      );
      if (matchedSub) {
        matchedSubKey = matchedSub.key;
        subConf = Math.max(0.75, rule.confidence - 0.04);
      }
    }

    return {
      categoryKey: matchedCat.key,
      categoryConfidence: rule.confidence,
      subcategoryKey: matchedSubKey,
      subcategoryConfidence: subConf,
    };
  }

  return null;
}
