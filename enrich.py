"""Verse enrichment — interlinear data from morphological Hebrew/Greek + Strong's + SDBH + SAHD."""

import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path


def normalize_greek(s):
    """Strip combining diacritical marks so accented forms match dictionary forms."""
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')


def normalize_strongs_num(strongs_num):
    """Normalize Strong's IDs from H0001/G0001 or H1/G1 into dictionary form."""
    if not strongs_num:
        return ""
    m = re.match(r"^([HG])0*(\d+)$", strongs_num.strip(), re.I)
    if not m:
        return strongs_num.strip().upper()
    return f"{m.group(1).upper()}{int(m.group(2))}"


DATA_DIR = Path(__file__).resolve().parent.parent.parent.parent / "Operations" / "Data" / "Levi"
SDBH_DIR = DATA_DIR / "sdbh" / "dictionaries"
SAHD_PATH = DATA_DIR / "sahd" / "sahd_enriched.json"
MORPHHB_DIR = DATA_DIR / "morphhb" / "wlc"
SBLGNT_DIR = DATA_DIR / "sblgnt"
STRONGS_DIR = DATA_DIR / "strongs"

# Caches
_strongs_hebrew = None
_strongs_greek = None
_greek_lemma_index = None  # lemma → Strong's number
_sdbh_hebrew = None  # Strong's number → SDBH entry
_sahd_data = None  # Hebrew word → SAHD entry

# Book name mappings
BOOK_TO_OSHB = {
    "Genesis": "Gen", "Exodus": "Exod", "Leviticus": "Lev", "Numbers": "Num",
    "Deuteronomy": "Deut", "Joshua": "Josh", "Judges": "Judg", "Ruth": "Ruth",
    "1 Samuel": "1Sam", "2 Samuel": "2Sam", "1 Kings": "1Kgs", "2 Kings": "2Kgs",
    "1 Chronicles": "1Chr", "2 Chronicles": "2Chr", "Ezra": "Ezra", "Nehemiah": "Neh",
    "Esther": "Esth", "Job": "Job", "Psalms": "Ps", "Proverbs": "Prov",
    "Ecclesiastes": "Eccl", "Song of Solomon": "Song", "Isaiah": "Isa",
    "Jeremiah": "Jer", "Lamentations": "Lam", "Ezekiel": "Ezek", "Daniel": "Dan",
    "Hosea": "Hos", "Joel": "Joel", "Amos": "Amos", "Obadiah": "Obad",
    "Jonah": "Jonah", "Micah": "Mic", "Nahum": "Nah", "Habakkuk": "Hab",
    "Zephaniah": "Zeph", "Haggai": "Hag", "Zechariah": "Zech", "Malachi": "Mal",
}

# NT book number mapping (morphgnt file prefix)
BOOK_TO_MORPHGNT = {
    "Matthew": "61-Mt", "Mark": "62-Mk", "Luke": "63-Lk", "John": "64-Jn",
    "Acts": "65-Ac", "Romans": "66-Ro", "1 Corinthians": "67-1Co",
    "2 Corinthians": "68-2Co", "Galatians": "69-Ga", "Ephesians": "70-Eph",
    "Philippians": "71-Php", "Colossians": "72-Col",
    "1 Thessalonians": "73-1Th", "2 Thessalonians": "74-2Th",
    "1 Timothy": "75-1Ti", "2 Timothy": "76-2Ti", "Titus": "77-Tit",
    "Philemon": "78-Phm", "Hebrews": "79-Heb", "James": "80-Jas",
    "1 Peter": "81-1Pe", "2 Peter": "82-2Pe", "1 John": "83-1Jn",
    "2 John": "84-2Jn", "3 John": "85-3Jn", "Jude": "86-Jud",
    "Revelation": "87-Re",
}

# NT book number for verse encoding (BBCCVV)
BOOK_TO_NUM = {
    "Matthew": 1, "Mark": 2, "Luke": 3, "John": 4, "Acts": 5,
    "Romans": 6, "1 Corinthians": 7, "2 Corinthians": 8, "Galatians": 9,
    "Ephesians": 10, "Philippians": 11, "Colossians": 12,
    "1 Thessalonians": 13, "2 Thessalonians": 14, "1 Timothy": 15,
    "2 Timothy": 16, "Titus": 17, "Philemon": 18, "Hebrews": 19,
    "James": 20, "1 Peter": 21, "2 Peter": 22, "1 John": 23,
    "2 John": 24, "3 John": 25, "Jude": 26, "Revelation": 27,
}

MORPH_POS = {
    "N-": "noun", "V-": "verb", "A-": "adj", "RA": "article",
    "RD": "demon.pron", "RI": "interrog.pron", "RP": "pers.pron",
    "RR": "rel.pron", "C-": "conj", "D-": "adverb", "P-": "prep",
    "X-": "particle", "I-": "interj",
}


def _parse_strongs_js(path):
    """Extract JSON object from a Strong's dictionary JS file using Node."""
    if not path.exists():
        return {}
    # Check for cached JSON version first
    cache_path = path.with_suffix(".json")
    if cache_path.exists() and cache_path.stat().st_mtime >= path.stat().st_mtime:
        return json.loads(cache_path.read_text(errors="replace"))
    # Use Node.js to eval the JS and output clean JSON
    import subprocess
    varname = "strongsHebrewDictionary" if "hebrew" in str(path) else "strongsGreekDictionary"
    try:
        result = subprocess.run(
            ["node", "-e", f"eval(require('fs').readFileSync('{path}','utf8'));process.stdout.write(JSON.stringify({varname}))"],
            capture_output=True, text=True, timeout=15,
        )
        if result.returncode != 0:
            print(f"[enrich] Node error: {result.stderr[:200]}")
            return {}
        data = json.loads(result.stdout)
        # Cache for next time
        cache_path.write_text(json.dumps(data, ensure_ascii=False))
        return data
    except Exception as e:
        print(f"[enrich] Failed to parse {path}: {e}")
        return {}


def load_strongs_hebrew():
    global _strongs_hebrew
    if _strongs_hebrew is not None:
        return _strongs_hebrew
    _strongs_hebrew = _parse_strongs_js(STRONGS_DIR / "hebrew" / "strongs-hebrew-dictionary.js")
    print(f"[enrich] Loaded {len(_strongs_hebrew)} Hebrew Strong's entries")
    return _strongs_hebrew


def load_strongs_greek():
    global _strongs_greek, _greek_lemma_index
    if _strongs_greek is not None:
        return _strongs_greek
    _strongs_greek = _parse_strongs_js(STRONGS_DIR / "greek" / "strongs-greek-dictionary.js")
    print(f"[enrich] Loaded {len(_strongs_greek)} Greek Strong's entries")
    # Build reverse index: lemma → Strong's number
    _greek_lemma_index = {}
    for snum, entry in _strongs_greek.items():
        lemma = entry.get("lemma", "")
        if lemma:
            _greek_lemma_index[normalize_greek(lemma)] = snum
    return _strongs_greek


def load_sdbh():
    """Load UBS Hebrew Dictionary, indexed by Strong's number."""
    global _sdbh_hebrew
    if _sdbh_hebrew is not None:
        return _sdbh_hebrew
    path = SDBH_DIR / "hebrew" / "JSON" / "UBSHebrewDic-v0.9.2-en.JSON"
    if not path.exists():
        _sdbh_hebrew = {}
        return _sdbh_hebrew
    data = json.loads(path.read_text(errors="replace"))
    _sdbh_hebrew = {}
    for entry in data:
        for sc in (entry.get("StrongCodes") or []):
            # Normalize to H#### format
            norm = sc.strip()
            if norm.startswith("H"):
                # Strip leading zeros: H0003 → H3
                num = norm[1:].lstrip("0") or "0"
                _sdbh_hebrew[f"H{num}"] = entry
    print(f"[enrich] Loaded {len(_sdbh_hebrew)} SDBH entries")
    return _sdbh_hebrew


def load_sahd():
    """Load SAHD enriched data, indexed by Hebrew word."""
    global _sahd_data
    if _sahd_data is not None:
        return _sahd_data
    if not SAHD_PATH.exists():
        _sahd_data = {}
        return _sahd_data
    data = json.loads(SAHD_PATH.read_text(errors="replace"))
    _sahd_data = {}
    for entry in data:
        word = entry.get("word_hebrew", "")
        if word:
            _sahd_data[word] = entry
    print(f"[enrich] Loaded {len(_sahd_data)} SAHD entries")
    return _sahd_data


def get_sdbh_info(strongs_num):
    """Get SDBH semantic domain and gloss for a Strong's number."""
    strongs_num = normalize_strongs_num(strongs_num)
    sdbh = load_sdbh()
    entry = sdbh.get(strongs_num)
    if not entry:
        return None
    result = {"lemma": entry.get("Lemma", ""), "domains": [], "glosses": [], "definition": "", "relatedLemmas": []}
    for bf in (entry.get("BaseForms") or []):
        for rl in (bf.get("RelatedLemmas") or []):
            result["relatedLemmas"].append(rl.get("Word", ""))
        for lex in (bf.get("LEXMeanings") or []):
            for dom in (lex.get("LEXDomains") or []):
                result["domains"].append(dom.get("Domain", ""))
            for sense in (lex.get("LEXSenses") or []):
                if sense.get("LanguageCode") == "en":
                    if sense.get("DefinitionShort"):
                        result["definition"] = sense["DefinitionShort"]
                    result["glosses"].extend(sense.get("Glosses") or [])
    return result if (result["domains"] or result["glosses"] or result["definition"]) else None


def get_sahd_info(hebrew_root):
    """Get SAHD cultural/semantic info for a Hebrew root."""
    sahd = load_sahd()
    entry = sahd.get(hebrew_root)
    if not entry:
        return None
    return {
        "word": entry.get("word_hebrew", ""),
        "english": entry.get("word_english", ""),
        "fields": entry.get("semantic_fields", []),
        "cultural": entry.get("cultural_context"),
        "conclusion": entry.get("conclusion"),
        "ane_function": entry.get("ane_function"),
        "cognates": entry.get("cognates", [])[:3],
    }


def get_related_words(strongs_num):
    """Get words related by root to the given Strong's number."""
    strongs_num = normalize_strongs_num(strongs_num)
    if strongs_num.startswith("H"):
        return _get_related_hebrew(strongs_num)
    elif strongs_num.startswith("G"):
        return _get_related_greek(strongs_num)
    return []


def _get_related_hebrew(strongs_num):
    sdbh_info = get_sdbh_info(strongs_num)
    if not sdbh_info or not sdbh_info.get("relatedLemmas"):
        return []
    strongs = load_strongs_hebrew()
    # Build reverse index: lemma → Strong's number (lazy, one-time)
    if not hasattr(_get_related_hebrew, "_rev"):
        _get_related_hebrew._rev = {}
        for sn, entry in strongs.items():
            lem = entry.get("lemma", "")
            if lem:
                _get_related_hebrew._rev[lem] = sn
                _get_related_hebrew._rev[re.sub(r'[\u0591-\u05C7]', '', lem)] = sn
    rev = _get_related_hebrew._rev
    related = []
    for lemma_text in sdbh_info["relatedLemmas"]:
        if not lemma_text:
            continue
        sn = rev.get(lemma_text) or rev.get(re.sub(r'[\u0591-\u05C7]', '', lemma_text))
        if not sn or sn == strongs_num:
            continue
        sentry = strongs.get(sn, {})
        rel_sdbh = get_sdbh_info(sn)
        related.append({
            "strongs": sn,
            "lemma": sentry.get("lemma", ""),
            "xlit": sentry.get("xlit", ""),
            "def": sentry.get("strongs_def", ""),
            "kjv": sentry.get("kjv_def", ""),
            "glosses": (rel_sdbh.get("glosses", []) if rel_sdbh else []),
            "domains": (rel_sdbh.get("domains", []) if rel_sdbh else []),
        })
    return related


def _get_related_greek(strongs_num):
    strongs = load_strongs_greek()
    entry = strongs.get(strongs_num, {})
    if not entry:
        return []
    deriv = entry.get("derivation", "")
    refs = re.findall(r'G(\d+)', deriv)
    related = []
    for num in refs:
        sn = f"G{num}"
        if sn == strongs_num:
            continue
        sentry = strongs.get(sn, {})
        if sentry:
            related.append({
                "strongs": sn,
                "lemma": sentry.get("lemma", ""),
                "translit": sentry.get("translit", ""),
                "def": sentry.get("strongs_def", ""),
                "kjv": sentry.get("kjv_def", ""),
            })
    return related


def is_ot(book):
    return book in BOOK_TO_OSHB


def is_nt(book):
    return book in BOOK_TO_MORPHGNT


def enrich_verse(book, chapter, verse):
    """Return interlinear word data for a verse."""
    if is_ot(book):
        return enrich_ot(book, chapter, verse)
    elif is_nt(book):
        return enrich_nt(book, chapter, verse)
    return {"error": f"Unknown book: {book}", "words": [], "testament": "unknown"}


def enrich_ot(book, chapter, verse):
    """Parse OSHB XML for Hebrew interlinear data."""
    strongs = load_strongs_hebrew()
    abbrev = BOOK_TO_OSHB[book]
    xml_path = MORPHHB_DIR / f"{abbrev}.xml"
    if not xml_path.exists():
        return {"words": [], "testament": "OT", "lang": "Hebrew", "error": "Data not found"}

    ns = {"osis": "http://www.bibletechnologies.net/2003/OSIS/namespace"}
    osis_id = f"{abbrev}.{chapter}.{verse}"

    tree = ET.parse(xml_path)
    root = tree.getroot()

    # Find the verse element
    verse_el = root.find(f".//osis:verse[@osisID='{osis_id}']", ns)
    if verse_el is None:
        return {"words": [], "testament": "OT", "lang": "Hebrew", "error": f"Verse {osis_id} not found"}

    words = []
    for w in verse_el.findall("osis:w", ns):
        text = w.text or ""
        lemma_raw = w.get("lemma", "")
        morph = w.get("morph", "")

        # Parse lemma — can be "b/7225" (prefix/number) or "1254 a"
        parts = lemma_raw.replace("/", " ").split()
        strong_nums = []
        for p in parts:
            num = re.sub(r'[^0-9]', '', p)
            if num:
                strong_nums.append(f"H{num}")

        # Look up definitions
        defs = []
        for sn in strong_nums:
            entry = strongs.get(sn, {})
            if entry:
                defs.append({
                    "strongs": sn,
                    "lemma": entry.get("lemma", ""),
                    "xlit": entry.get("xlit", ""),
                    "pron": entry.get("pron", ""),
                    "def": entry.get("strongs_def", ""),
                    "kjv": entry.get("kjv_def", ""),
                })

        # SDBH semantic info
        sdbh_info = None
        for sn in strong_nums:
            sdbh_info = get_sdbh_info(sn)
            if sdbh_info:
                break

        word_data = {
            "text": text,
            "morph": morph,
            "strongs": strong_nums,
            "defs": defs,
        }
        if sdbh_info:
            word_data["sdbh"] = sdbh_info

        words.append(word_data)

    # SAHD cultural context for significant roots in the verse
    sahd_entries = []
    seen_roots = set()
    for w in words:
        for d in w.get("defs", []):
            lemma = d.get("lemma", "")
            # Strip niqqud to get consonantal root for SAHD lookup
            root = re.sub(r'[\u0591-\u05C7]', '', lemma)
            if root and root not in seen_roots:
                seen_roots.add(root)
                sahd = get_sahd_info(root)
                if sahd:
                    sahd_entries.append(sahd)

    result = {"words": words, "testament": "OT", "lang": "Hebrew"}
    if sahd_entries:
        result["sahd"] = sahd_entries
    return result


def enrich_nt(book, chapter, verse):
    """Parse morphGNT for Greek interlinear data."""
    strongs = load_strongs_greek()
    prefix = BOOK_TO_MORPHGNT[book]
    txt_path = SBLGNT_DIR / f"{prefix}-morphgnt.txt"
    if not txt_path.exists():
        return {"words": [], "testament": "NT", "lang": "Greek", "error": "Data not found"}

    book_num = BOOK_TO_NUM[book]
    # Verse code: BBCCVV
    verse_code = f"{book_num:02d}{int(chapter):02d}{int(verse):02d}"

    words = []
    for line in txt_path.read_text(errors="replace").splitlines():
        parts = line.strip().split()
        if len(parts) < 6:
            continue
        if parts[0] != verse_code:
            continue

        pos = parts[1]
        morph = parts[2]
        word_text = parts[3]  # text form
        # MorphGNT columns: text, word, normalized word, lemma. Use the lemma
        # column so inflected forms still resolve to their Strong's entries.
        lemma = parts[6] if len(parts) > 6 else parts[5]

        # Look up Strong's by lemma
        snum = _greek_lemma_index.get(normalize_greek(lemma), "") if _greek_lemma_index else ""
        entry = strongs.get(snum, {}) if snum else {}

        word_data = {
            "text": word_text,
            "lemma": lemma,
            "morph": morph,
            "pos": MORPH_POS.get(pos, pos),
            "strongs": [snum] if snum else [],
            "defs": [],
        }

        if entry:
            word_data["defs"].append({
                "strongs": snum,
                "lemma": entry.get("lemma", ""),
                "translit": entry.get("translit", ""),
                "def": entry.get("strongs_def", ""),
                "kjv": entry.get("kjv_def", ""),
            })

        words.append(word_data)

    return {"words": words, "testament": "NT", "lang": "Greek"}
