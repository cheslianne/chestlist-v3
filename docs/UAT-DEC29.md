# Test week checklist — Dec 29–30, 2026

The new features since the main UAT (`docs/UAT.md`), to test with your **real account** on chestlist.onrender.com.
About 9 short batches. Mark each line `[✓]` pass, `[✗]` fail (write what happened in the log at the bottom), or `[–]` skip.

**Before you start**
- Use Chrome on your laptop. For the phone lines, use your phone or Chrome's phone view (`390×844`).
- If a page still looks old, close the tab and open it again.
- This checks the live app on chestlist.onrender.com, built from `chestlist-v3`. The new `chestlist-v4` work (new design, phone space menu, Dart engine) isn't deployed anywhere yet, so it isn't covered here.
- The night sleep fix for naps (pull request 33) went live on Dec 28, so G2 should now match even on days you napped.

| Batch | What it covers | Lines | Status |
| :---: | :--- | :---: | :---: |
| A | Meals, groceries and receipt scan | 7 | `[ ]` |
| B | Routines and habits | 6 | `[ ]` |
| C | Overview, Sunday Reset, Projects and goals | 6 | `[ ]` |
| D | Library | 8 | `[ ]` |
| E | Learning | 6 | `[ ]` |
| F | Bucket list | 6 | `[ ]` |
| G | Watch sync and Huawei | 6 | `[ ]` |
| H | Achievements, Life Compass, Planner moves | 4 | `[ ]` |
| I | Phone, logout and privacy | 5 | `[ ]` |

---

## A — Meals, groceries and receipt scan (Planner › Meals)

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| A1 | Type a dinner for tomorrow in its slot and save. Refresh the page. | The dinner is still there. | `[ ]` |
| A2 | Log a real lunch as an expense: Food › Lunch. Open Meals. | Today's Lunch shows that meal with its price and the receipt mark. | `[ ]` |
| A3 | Log a Food › Merienda and a Food › Midnight snack expense. | Both fill their own rows for today. | `[ ]` |
| A4 | Add 3 grocery items with prices, tick 2, press **Log ₱… as Groceries**. | One Food › Groceries expense for the 2 ticked items; they leave the list, the third stays. | `[ ]` |
| A5 | Press **Scan a receipt** and pick a photo of a real grocery receipt. | A list of items and prices to check. Lines you can't read can be fixed or removed. | `[ ]` |
| A6 | Fix one line, pick the wallet you paid with, press **Log ₱… from …**. | One Groceries expense from that wallet; that wallet's balance goes down by the total; the items are in the expense note. | `[ ]` |
| A7 | Scan a photo that isn't a receipt (a selfie). | A friendly "could not read items" message; nothing is logged. | `[ ]` |

## B — Routines and habits (Planner › Today and Habits)

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| B1 | Open the Morning routine and press **Suggested steps**. | Water, 4 AM walk, vitamins, skincare, Study, Top 3 are offered; adding them keeps that order. | `[ ]` |
| B2 | Open the Night routine, set the reading pages to 15, add the steps. | A step that says "Read a book: 15 pages". | `[ ]` |
| B3 | Press **Edit** on a routine card, rename one step, save. | The new name shows; nothing else moved. | `[ ]` |
| B4 | Tick 3 morning steps, refresh. | The ticks stay for today only. | `[ ]` |
| B5 | In Habits, switch **This week** and **Whole month**. | One habits card; the week list and the month grid swap in place. | `[ ]` |
| B6 | Pick an older month. | The month grid shows, with no week list. | `[ ]` |

## C — Overview, Sunday Reset, Projects and goals

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| C1 | Do the morning check-in with moods, sleep, energy and Top 3. | The summary shows mood stickers, sleep and energy as dots, and the Top 3 as a numbered list. | `[ ]` |
| C2 | Tick two tasks in Your day. | They fold into **Done (2)**; the next task moves up with the **Next** tag. | `[ ]` |
| C3 | Type in a Top 3 box. | No old browser suggestions pop up. | `[ ]` |
| C4 | Open Sunday Reset on Sunday, Jan 3. | "Your week, wrapped" shows tasks done, top category, spending vs budget, sleep, habits and top mood. | `[ ]` |
| C5 | In Planner › Goals, add a project and pick the goal it serves. | The project card says which goal; that goal lists the project with its tasks done. | `[ ]` |
| C6 | Look at the Life Compass and Your year by month. | Pastel area boxes; 12 month boxes, darker as more of that month's goals are done. | `[ ]` |

## D — Library (left menu)

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| D1 | Search "Mapapansin Kaya" and a Bob Ong title. | Filipino books appear near the top, each only once, with covers where the catalogue has one. | `[ ]` |
| D2 | Add the book you'll read first in January as Reading. | It shows under Reading now with its page count. | `[ ]` |
| D3 | Press + a few times, then hold + for 2 seconds. Wait a moment, refresh. | The page keeps counting while held; after refresh the page stays and "Pages this year" went up. | `[ ]` |
| D4 | Press − once. | The page goes back one and today's pages go down by one. | `[ ]` |
| D5 | Save a quote at the page you're on. | It shows under Saved quotes with the book and page. | `[ ]` |
| D6 | Set a goal of books for 2027. | "0 of N" shows; you can change it again. | `[ ]` |
| D7 | Type the last page number of a short book. | It moves to Finished and asks for a rating and one line, which you can skip. | `[ ]` |
| D8 | Switch between list and Bookshelf view, refresh. | Covers on shelves; the view you picked is remembered. | `[ ]` |

## E — Learning (left menu)

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| E1 | Add a real course with a platform, a link and 3 modules (one per line). | A card with "0 of 3 modules" and the first module as Next. | `[ ]` |
| E2 | Try a link that doesn't start with https:// | It is refused with a clear message. | `[ ]` |
| E3 | Tick the first module. | "1 of 3", 33%, and Next moves to module 2. | `[ ]` |
| E4 | Press **+30m** under "Studied today?" | "30m this week" shows on the card and at the top. | `[ ]` |
| E5 | Open the link icon. | The course opens in a new tab. | `[ ]` |
| E6 | Switch to **Table** and sort by Progress, then Finish by. | One row per course; each header sorts both ways. | `[ ]` |

## F — Bucket list (left menu)

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| F1 | Add an item with a kind, a year and a cost, linked to a savings jar. | It shows under Still to do with the jar's saved amount and bar. | `[ ]` |
| F2 | Use the kind chips to filter. | Only that kind shows; All brings everything back. | `[ ]` |
| F3 | Tick an item done. | It moves to Done as a polaroid with today's date. | `[ ]` |
| F4 | Press **Add a photo** on it and pick a photo. | The photo fills the polaroid; refresh, it's still there. | `[ ]` |
| F5 | Press **Not done yet**. | It goes back to Still to do. | `[ ]` |
| F6 | Delete a test item that has a photo. | It asks first, then it's gone. | `[ ]` |

## G — Watch sync and Huawei (Energy & Cycle)

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| G1 | Open Energy & Cycle and find **Watch sync**. Press **Sync now**. | "Synced … from your watch" or "Everything from your watch is already here"; a Last sync time. | `[ ]` |
| G2 | Compare last night's sleep and steps with the Huawei Health app, including a day you napped. | Same night sleep and steps; a nap doesn't replace the night. | `[ ]` |
| G3 | Type a sleep time yourself for one day, then sync again. | Your typed sleep stays. | `[ ]` |
| G4 | Import a Huawei sleep screenshot. | It reads the hours and score, and you confirm before it saves. | `[ ]` |
| G5 | Import the Huawei export ZIP (planned for Dec 31). | Sleep with bedtime and wake time fills in; nothing you typed is replaced. | `[–]` |
| G6 | Look at a workout from your watch. | It shows once, not twice. | `[ ]` |

## H — Achievements, Life Compass, Planner moves

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| H1 | Add an achievement with a photo as proof. | The photo shows on it; refresh, still there. | `[ ]` |
| H2 | Change the photo, then remove it. | The old one is replaced, then gone. | `[ ]` |
| H3 | On the Planner day grid, drag a block down. | It moves in 15-minute steps and keeps its length. | `[ ]` |
| H4 | Click a block once without dragging; also try ↑ ↓ on a focused block. | A click opens the editor; the arrows move it 15 minutes. | `[ ]` |

## I — Phone, logout and privacy

| ID | Do this | You should see | Status |
| :--- | :--- | :--- | :---: |
| I1 | On the phone, open every space from the bottom menu. | No sideways scrolling. Library, Learning and Bucket list are **not** in the phone menu yet (known, phone pass). | `[ ]` |
| I2 | On the phone, try the receipt scan and the page counter. | Both work by touch; holding + doesn't scroll the page. | `[ ]` |
| I3 | Open Settings & data › Change password. | It asks your current password first; new ones need 12 characters, a letter and a number. | `[ ]` |
| I4 | Log out, then look at the login page. | You're logged out; logging back in shows all your data. | `[ ]` |
| I5 | Open the Privacy Policy. | It says a copy of money data stays in the browser while logged in. (The receipt scan line is not in it yet.) | `[ ]` |

---

## Log

```text
[ID] What happened, and what you expected (+ screenshot if you can)
```
