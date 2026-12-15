-- =============================================================================
-- Built-in subcategories (fix): the app's default subcategories (Breakfast, Beverages,
-- Groceries, …) existed only in app code, so an expense saved with one failed the
-- transactions → subcategories foreign key ("Something went wrong").
-- Adds them as system rows (user_id null) with the same ids the app uses, under the
-- existing system category of the same key. Readable by everyone through the existing
-- "Users can read system and own subcategories" policy; no one can edit them.
-- Also: system categories stored icon names ("Utensils", "Bus"), which screens showed
-- as words before the label ("Utensils Food"). They become the app's emoji.
-- =============================================================================

insert into public.subcategories (id, category_id, user_id, key, label, sort_order, is_archived)
select v.id, c.id, null, v.sub_key, v.label, v.sort_order, false
from (values
    ('food', '00000000-0000-4000-8000-000000010101'::uuid, 'breakfast', 'Breakfast', 0),
    ('food', '00000000-0000-4000-8000-000000010102'::uuid, 'lunch', 'Lunch', 1),
    ('food', '00000000-0000-4000-8000-000000010103'::uuid, 'dinner', 'Dinner', 2),
    ('food', '00000000-0000-4000-8000-000000010104'::uuid, 'merienda', 'Merienda', 3),
    ('food', '00000000-0000-4000-8000-000000010105'::uuid, 'eating_out', 'Eating out', 4),
    ('food', '00000000-0000-4000-8000-000000010106'::uuid, 'beverages', 'Beverages', 5),
    ('food', '00000000-0000-4000-8000-000000010107'::uuid, 'cravings', 'Cravings', 6),
    ('food', '00000000-0000-4000-8000-000000010108'::uuid, 'groceries', 'Groceries', 7),
    ('social_life', '00000000-0000-4000-8000-000000010201'::uuid, 'friends', 'Friends', 0),
    ('social_life', '00000000-0000-4000-8000-000000010202'::uuid, 'family', 'Family', 1),
    ('social_life', '00000000-0000-4000-8000-000000010203'::uuid, 'org_fellowship', 'Org / Fellowship', 2),
    ('social_life', '00000000-0000-4000-8000-000000010204'::uuid, 'dates', 'Dates', 3),
    ('social_life', '00000000-0000-4000-8000-000000010205'::uuid, 'treats', 'Treats (libre)', 4),
    ('pets', '00000000-0000-4000-8000-000000010301'::uuid, 'pet_food', 'Pet food', 0),
    ('pets', '00000000-0000-4000-8000-000000010302'::uuid, 'vet', 'Vet', 1),
    ('pets', '00000000-0000-4000-8000-000000010303'::uuid, 'grooming', 'Grooming', 2),
    ('pets', '00000000-0000-4000-8000-000000010304'::uuid, 'supplies', 'Supplies', 3),
    ('transport', '00000000-0000-4000-8000-000000010401'::uuid, 'jeep', 'Jeep', 0),
    ('transport', '00000000-0000-4000-8000-000000010402'::uuid, 'bus', 'Bus', 1),
    ('transport', '00000000-0000-4000-8000-000000010403'::uuid, 'tricycle', 'Tricycle', 2),
    ('transport', '00000000-0000-4000-8000-000000010404'::uuid, 'mrt_lrt', 'MRT / LRT', 3),
    ('transport', '00000000-0000-4000-8000-000000010405'::uuid, 'grab_taxi', 'Grab / Taxi', 4),
    ('transport', '00000000-0000-4000-8000-000000010406'::uuid, 'motor_taxi', 'Motor taxi', 5),
    ('transport', '00000000-0000-4000-8000-000000010407'::uuid, 'e_trike', 'E-trike', 6),
    ('transport', '00000000-0000-4000-8000-000000010408'::uuid, 'gas', 'Gas', 7),
    ('transport', '00000000-0000-4000-8000-000000010409'::uuid, 'parking', 'Parking', 8),
    ('transport', '00000000-0000-4000-8000-000000010410'::uuid, 'beep_card', 'Beep card', 9),
    ('culture', '00000000-0000-4000-8000-000000010501'::uuid, 'movies', 'Movies', 0),
    ('culture', '00000000-0000-4000-8000-000000010502'::uuid, 'music', 'Music', 1),
    ('culture', '00000000-0000-4000-8000-000000010503'::uuid, 'books', 'Books', 2),
    ('culture', '00000000-0000-4000-8000-000000010504'::uuid, 'games', 'Games', 3),
    ('culture', '00000000-0000-4000-8000-000000010505'::uuid, 'apps_subscriptions', 'Apps & subscriptions', 4),
    ('culture', '00000000-0000-4000-8000-000000010506'::uuid, 'events', 'Events', 5),
    ('household', '00000000-0000-4000-8000-000000010601'::uuid, 'appliances', 'Appliances', 0),
    ('household', '00000000-0000-4000-8000-000000010602'::uuid, 'furniture', 'Furniture', 1),
    ('household', '00000000-0000-4000-8000-000000010603'::uuid, 'kitchen', 'Kitchen', 2),
    ('household', '00000000-0000-4000-8000-000000010604'::uuid, 'toiletries', 'Toiletries', 3),
    ('household', '00000000-0000-4000-8000-000000010605'::uuid, 'laundry', 'Laundry', 4),
    ('household', '00000000-0000-4000-8000-000000010606'::uuid, 'dues', 'Dues', 5),
    ('household', '00000000-0000-4000-8000-000000010607'::uuid, 'repairs', 'Repairs', 6),
    ('apparel', '00000000-0000-4000-8000-000000010701'::uuid, 'clothing', 'Clothing', 0),
    ('apparel', '00000000-0000-4000-8000-000000010702'::uuid, 'shoes', 'Shoes', 1),
    ('apparel', '00000000-0000-4000-8000-000000010703'::uuid, 'accessories', 'Accessories', 2),
    ('beauty', '00000000-0000-4000-8000-000000010801'::uuid, 'cosmetics', 'Cosmetics', 0),
    ('beauty', '00000000-0000-4000-8000-000000010802'::uuid, 'skincare', 'Skincare', 1),
    ('beauty', '00000000-0000-4000-8000-000000010803'::uuid, 'salon', 'Salon', 2),
    ('health', '00000000-0000-4000-8000-000000010901'::uuid, 'medicine', 'Medicine', 0),
    ('health', '00000000-0000-4000-8000-000000010902'::uuid, 'vitamins', 'Vitamins', 1),
    ('health', '00000000-0000-4000-8000-000000010903'::uuid, 'hygiene', 'Hygiene', 2),
    ('health', '00000000-0000-4000-8000-000000010904'::uuid, 'clinic_hospital', 'Clinic / Hospital', 3),
    ('health', '00000000-0000-4000-8000-000000010905'::uuid, 'dental', 'Dental', 4),
    ('education', '00000000-0000-4000-8000-000000011001'::uuid, 'tuition', 'Tuition', 0),
    ('education', '00000000-0000-4000-8000-000000011002'::uuid, 'school_supplies', 'School supplies', 1),
    ('education', '00000000-0000-4000-8000-000000011003'::uuid, 'printing', 'Printing', 2),
    ('education', '00000000-0000-4000-8000-000000011004'::uuid, 'textbooks', 'Textbooks', 3),
    ('education', '00000000-0000-4000-8000-000000011005'::uuid, 'projects', 'Projects', 4),
    ('education', '00000000-0000-4000-8000-000000011006'::uuid, 'thesis', 'Thesis', 5),
    ('bills', '00000000-0000-4000-8000-000000011101'::uuid, 'load', 'Load', 0),
    ('bills', '00000000-0000-4000-8000-000000011102'::uuid, 'internet', 'Internet', 1),
    ('bills', '00000000-0000-4000-8000-000000011103'::uuid, 'electricity', 'Electricity', 2),
    ('bills', '00000000-0000-4000-8000-000000011104'::uuid, 'water', 'Water', 3),
    ('bills', '00000000-0000-4000-8000-000000011105'::uuid, 'rent', 'Rent', 4),
    ('gift', '00000000-0000-4000-8000-000000011201'::uuid, 'birthday', 'Birthday', 0),
    ('gift', '00000000-0000-4000-8000-000000011202'::uuid, 'holiday', 'Holiday', 1),
    ('gift', '00000000-0000-4000-8000-000000011203'::uuid, 'other_gifts', 'Other gifts', 2)
) as v(cat_key, id, sub_key, label, sort_order)
join public.categories c on c.key = v.cat_key and c.user_id is null
on conflict (id) do nothing;

update public.categories c
set icon = v.emoji
from (values
    ('food', '🍽️'), ('social_life', '🎉'), ('pets', '🐾'), ('transport', '🚌'),
    ('culture', '🎬'), ('household', '🏠'), ('apparel', '👕'), ('beauty', '✨'),
    ('health', '💊'), ('education', '📚'), ('bills', '💡'), ('gift', '🎁'),
    ('others', '📦')
) as v(cat_key, emoji)
where c.user_id is null and c.key = v.cat_key and c.icon ~ '^[A-Za-z][A-Za-z0-9]*$';
