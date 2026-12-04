"""Build the starter catalogue from the official CoFID 2021 spreadsheet."""

import json
import re
import sys
from collections import Counter
from pathlib import Path

from openpyxl import load_workbook

# Round-robin across familiar UK ingredients and dishes, rather than claiming
# an unsupported popularity ranking from CoFID.
KEYWORDS = (
    "apple|banana|orange|pear|strawberry|raspberry|blueberry|grape|melon|mango|pineapple|peach|"
    "plum|kiwi|avocado|tomato|potato|sweet potato|carrot|broccoli|cauliflower|cabbage|"
    "spinach|lettuce|cucumber|onion|leek|pepper|mushroom|courgette|peas|beans|lentils|chickpeas|"
    "corn|aubergine|asparagus|beetroot|parsnip|squash|garlic|rice|pasta|noodle|couscous|quinoa|"
    "oats|porridge|bread|pitta|bagel|wrap|flour|cereal|wheat|biscuit|cracker|"
    "milk|yogurt|yoghurt|cheese|cheddar|mozzarella|cottage cheese|butter|cream|egg|"
    "chicken|turkey|beef|lamb|pork|bacon|ham|sausage|mince|salmon|tuna|cod|haddock|"
    "prawn|sardine|mackerel|fish|tofu|almond|peanut|cashew|walnut|seeds|oil|"
    "hummus|soup|curry|pizza|lasagne|sandwich|chips|chocolate"
).split("|")
STAPLES = (
    "14-319", "14-318", "14-327", "11-1145", "11-981", "18-323",
    "12-313", "13-490", "11-862", "11-861", "12-379",
)


def build(path: Path):
    sheet = load_workbook(path, read_only=True, data_only=True)["1.3 Proximates"]
    rows = list(sheet.iter_rows(values_only=True))[3:]
    code_counts = Counter(str(row[0]) for row in rows if row[0])
    queues = [[] for _ in KEYWORDS]
    staples = {}
    for row in rows:
        code, name = row[:2]
        if not code or not name or code_counts[str(code)] != 1:
            continue
        # Do not silently substitute zero for CoFID's unknown (N) or trace (Tr).
        try:
            protein, fat, carbs, calories = (float(row[i]) for i in (9, 10, 11, 12))
        except (ValueError, TypeError):
            continue
        if not (0 <= protein <= 100 and 0 <= fat <= 100 and 0 <= carbs <= 100 and 0 <= calories <= 900):
            continue
        name_lower = name.lower()
        if any(term in name_lower for term in ("weighed with", "alcoholic", "raw, skin only")):
            continue
        food = {
            "code": "cofid-" + str(code).lower(),
            "name": name,
            "brand": "CoFID 2021",
            "calories": calories,
            "protein": protein,
            "carbs": carbs,
            "fat": fat,
            "servingSize": "100 g",
        }
        if str(code) in STAPLES:
            staples[str(code)] = food
        for i, keyword in enumerate(KEYWORDS):
            if re.search(r"^" + re.escape(keyword) + r"\w*\b", name_lower):
                queues[i].append(food)

    for queue in queues:
        queue.sort(key=lambda food: (
            0 if any(word in food["name"].lower() for word in ("average", "plain", "flesh only", ", raw")) else 1,
            len(food["name"]), food["name"]
        ))
    if len(staples) != len(STAPLES):
        raise ValueError("A required staple is missing or has incomplete nutrients")
    selected = [staples[code] for code in STAPLES]
    seen = {food["code"] for food in selected}
    while len(selected) < 500:
        added = False
        for queue in queues:
            while queue and queue[0]["code"] in seen:
                queue.pop(0)
            if queue:
                food = queue.pop(0)
                seen.add(food["code"])
                selected.append(food)
                added = True
                if len(selected) == 500:
                    break
        if not added:
            raise ValueError(f"Only {len(selected)} foods with complete numeric nutrients")
    return selected


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: build-cofid-catalog.py <CoFID-2021.xlsx> <output.json>")
    output = {
        "attribution": {
            "source": "Adapted from McCance and Widdowson's Composition of Foods Integrated Dataset 2021, Public Health England, Crown copyright: https://www.gov.uk/government/publications/composition-of-foods-integrated-dataset-cofid",
            "licence": "Open Government Licence v3.0: https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
        },
        "foods": build(Path(sys.argv[1])),
    }
    Path(sys.argv[2]).write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
