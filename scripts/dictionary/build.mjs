/**
 * Rebuilds the word lists in src/data from open data.
 *
 * Usage: npm run build:dictionary
 *
 * The first run streams about 5.5 GB from Google Books and needs `unzip`.
 * Results are cached in .cache/, so later runs take seconds.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";

import wordlist from "wordlist-english";

const NOUN_COUNT = 6000;
const VERB_COUNT = 2000;
const ADJECTIVE_COUNT = 2000;
const ADVERB_COUNT = 500;

/* Books printed before this year are ignored, so the words are current. */
const FROM_YEAR = 2000;

/* Rarer strings are mostly scanning errors. */
const MIN_COUNT = 200;

/* A word stays only if it is a noun or a verb in at least this share of its
 * uses. This drops words like "good" or "last". */
const MIN_NOUN_VERB_SHARE = 0.1;

/* The same for adjectives and adverbs. It is higher, because WordNet lists many
 * verb forms as adjectives. */
const MIN_MODIFIER_SHARE = 0.3;

/* If the singular is a smaller share of a noun than this, the plural is a word
 * of its own: "species" does not make "specie" common. */
const MIN_SINGULAR_SHARE = 0.04;

/* SCOWL levels up to 60 are the ones recommended for spell checkers. */
const SCOWL_LEVELS = [10, 20, 35, 40, 50, 55, 60];

const NGRAMS_URL = "https://storage.googleapis.com/books/ngrams/books/20200217";
const WORDNET_URL = "https://en-word.net/downloads/english-wordnet-2025-json.zip";

/* Fiction brings everyday words, the general corpus brings the rest. */
const CORPORA = [
  { name: "eng-us", files: 14 },
  { name: "eng-fiction", files: 1 },
];

const POS_TAGS = ["NOUN", "VERB", "ADJ", "ADV", "PRON", "DET", "ADP", "NUM", "CONJ", "PRT"];
const TOKEN = /^([A-Za-z]{1,24})(_(?:NOUN|VERB|ADJ|ADV|PRON|DET|ADP|NUM|CONJ|PRT|X|PROPN))?$/;

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "../..");
const cache = path.join(root, ".cache");

fs.mkdirSync(cache, { recursive: true });

const excluded = new Set(Object.values(readJson(path.join(here, "exclude.json"))).flat());
const { inflectedLemmas } = readJson(path.join(here, "keep.json"));

const scowl = new Set(
  SCOWL_LEVELS.flatMap((level) => [
    ...wordlist[`english/${level}`],
    ...wordlist[`english/american/${level}`],
  ]),
);

const corpora = [];

for (const corpus of CORPORA) corpora.push(await loadCorpus(corpus));

const entries = await loadWordNet();
const candidates = rankLemmas();
const inflections = collectInflections(candidates);

const kept = candidates.filter(
  ({ word, pos }) =>
    scowl.has(word) &&
    !excluded.has(word) &&
    (!inflections[pos].has(word) || inflectedLemmas.includes(word)),
);

const known = new Set(Object.keys(entries));
const unknown = [...excluded].filter((word) => !known.has(word));

if (unknown.length > 0)
  throw new Error(`Not in WordNet, check exclude.json: ${unknown.join(", ")}`);

const nouns = kept.filter(({ pos }) => pos === "noun").slice(0, NOUN_COUNT);
const verbs = kept.filter(({ pos }) => pos === "verb").slice(0, VERB_COUNT);
const taken = new Set([...nouns, ...verbs].map(({ word }) => word));

const functionWords = Object.values(readJson(path.join(here, "function-words.json")))
  .flat()
  .filter((word) => !taken.has(word))
  .map((word) => ({ word, frequency: frequency([word], ...POS_TAGS) }))
  .sort(byFrequency);

for (const { word } of functionWords) taken.add(word);

const modifiers = rankModifiers();
const adjectives = modifiers.filter(({ pos }) => pos === "adjective").slice(0, ADJECTIVE_COUNT);
const adverbs = modifiers.filter(({ pos }) => pos === "adverb").slice(0, ADVERB_COUNT);

const lists = { nouns, verbs, adjectives, adverbs, "function-words": functionWords };

for (const [name, items] of Object.entries(lists)) write(name, items);

/* One letter per word shows how the lists mix by frequency: noun, verb,
 * adjective, adverb (d) or function word. */
const letters = { nouns: "n", verbs: "v", adjectives: "a", adverbs: "d", "function-words": "f" };
const order = Object.entries(lists)
  .flatMap(([name, items]) => items.map((item) => ({ ...item, letter: letters[name] })))
  .sort(byFrequency)
  .map(({ letter }) => letter)
  .join("");

fs.writeFileSync(path.join(root, "src/data/order.json"), JSON.stringify(order) + "\n");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function write(name, items) {
  const words = items.map(({ word }) => word);

  fs.writeFileSync(path.join(root, `src/data/${name}.json`), JSON.stringify(words) + "\n");
  console.log(
    `${name}: ${words.length}, last word is used ${items.at(-1).frequency.toFixed(2)} times per million`,
  );
}

/** Counts of every word and word_TAG, with the corpus size. */
async function loadCorpus({ name, files }) {
  const counts = new Map();
  let total = 0;

  for (let i = 0; i < files; i++) {
    const file = `1-${pad(i)}-of-${pad(files)}.gz`;
    const cached = path.join(cache, `${name}_${file}.tsv`);

    if (!fs.existsSync(cached)) await aggregate(`${NGRAMS_URL}/${name}/${file}`, cached);

    for (const line of fs.readFileSync(cached, "utf8").split("\n")) {
      if (!line) continue;

      const [token, count] = line.split("\t");

      counts.set(token, Number(count));

      if (!token.includes("_")) total += Number(count);
    }
  }

  return { counts, total };
}

function pad(number) {
  return String(number).padStart(5, "0");
}

/** Sums the yearly counts of one n-gram file. Line: token, then "year,count,books". */
async function aggregate(url, output) {
  console.log(`Reading ${url}`);

  const response = await fetch(url);

  if (!response.ok) throw new Error(`${url}: ${response.status}`);

  const gunzip = createGunzip();
  const input = Readable.fromWeb(response.body);

  input.on("error", (error) => gunzip.destroy(error));

  const lines = [];

  for await (const line of createInterface({ input: input.pipe(gunzip), crlfDelay: Infinity })) {
    const [token, ...years] = line.split("\t");

    if (!TOKEN.test(token)) continue;

    let count = 0;

    for (const item of years) {
      const [year, matches] = item.split(",");

      if (Number(year) >= FROM_YEAR) count += Number(matches);
    }

    if (count >= MIN_COUNT) lines.push(`${token}\t${count}\n`);
  }

  fs.writeFileSync(`${output}.tmp`, lines.join(""));
  fs.renameSync(`${output}.tmp`, output);
}

async function loadWordNet() {
  const dir = path.join(cache, "wordnet");

  if (!fs.existsSync(dir)) {
    const response = await fetch(WORDNET_URL);

    if (!response.ok) throw new Error(`${WORDNET_URL}: ${response.status}`);

    fs.writeFileSync(`${dir}.zip`, Buffer.from(await response.arrayBuffer()));
    execFileSync("unzip", ["-q", `${dir}.zip`, "entries-*.json", "-d", dir]);
  }

  const files = fs.readdirSync(dir).filter((file) => file.startsWith("entries-"));

  return Object.assign({}, ...files.map((file) => readJson(path.join(dir, file))));
}

/** Every one-word lemma that is a noun or a verb, most frequent first. */
function rankLemmas() {
  const lemmas = [];

  for (const [word, entry] of Object.entries(entries)) {
    if (!/^[a-z]{2,}$/.test(word)) continue;

    const noun = "n" in entry || "n-1" in entry;
    const verb = "v" in entry || "v-1" in entry;

    if (!noun && !verb) continue;
    if (nounVerbShare(word, noun, verb) < MIN_NOUN_VERB_SHARE) continue;

    const nounForms = noun ? [plural(word), ...irregularForms(entry, "n")] : [];
    const verbForms = verb ? [...regularVerbForms(word), ...irregularForms(entry, "v")] : [];
    const nounFrequency = noun ? nounLemmaFrequency(word, nounForms) : 0;
    const verbFrequency = verb ? frequency([word, ...verbForms], "VERB") : 0;

    /* Each word goes to one list only, otherwise a text could repeat it. */
    const pos = nounFrequency >= verbFrequency ? "noun" : "verb";

    lemmas.push({ word, pos, nounForms, verbForms, frequency: nounFrequency + verbFrequency });
  }

  return lemmas.sort(byFrequency);
}

/** Adjectives and adverbs that are not in the other lists. */
function rankModifiers() {
  const items = [];

  for (const [word, entry] of Object.entries(entries)) {
    if (!/^[a-z]{2,}$/.test(word)) continue;
    if (!scowl.has(word) || excluded.has(word) || taken.has(word)) continue;

    const adjective = "a" in entry || "s" in entry ? frequency([word], "ADJ") : 0;
    const adverb = "r" in entry ? frequency([word], "ADV") : 0;

    if ((adjective + adverb) / frequency([word], ...POS_TAGS) < MIN_MODIFIER_SHARE) continue;

    const pos = adjective >= adverb ? "adjective" : "adverb";

    items.push({ word, pos, frequency: adjective + adverb });
  }

  return items.sort(byFrequency);
}

function byFrequency(a, b) {
  return b.frequency - a.frequency || (a.word < b.word ? -1 : 1);
}

/** WordNet lists some plurals and past forms as separate words: "eyes", "felt". */
function collectInflections(lemmas) {
  const noun = new Set();
  const verb = new Set();

  for (const { word, nounForms, verbForms } of lemmas) {
    if (!scowl.has(word)) continue;

    for (const form of nounForms) if (form !== word) noun.add(form);
    for (const form of verbForms) if (form !== word) verb.add(form);
  }

  return { noun, verb };
}

function nounVerbShare(word, noun, verb) {
  let matching = 0;
  let all = 0;

  for (const { counts, total } of corpora) {
    for (const tag of POS_TAGS) {
      const share = (counts.get(`${word}_${tag}`) ?? 0) / total;

      all += share;

      if ((tag === "NOUN" && noun) || (tag === "VERB" && verb)) matching += share;
    }
  }

  return all === 0 ? 0 : matching / all;
}

function nounLemmaFrequency(word, forms) {
  const total = frequency([word, ...forms], "NOUN");

  return frequency([word], "NOUN") / total < MIN_SINGULAR_SHARE ? 0 : total;
}

/** Uses per million words: geometric mean, so a word must be common in both corpora. */
function frequency(forms, ...tags) {
  const perMillion = corpora.map(({ counts, total }) => {
    let count = 0;

    for (const form of new Set(forms)) {
      for (const tag of tags) count += counts.get(`${form}_${tag}`) ?? 0;
    }

    return (count / total) * 1e6;
  });

  return Math.sqrt((perMillion[0] + 0.01) * (perMillion[1] + 0.01));
}

function irregularForms(entry, pos) {
  return Object.keys(entry)
    .filter((key) => key.startsWith(pos))
    .flatMap((key) => entry[key].form ?? []);
}

function plural(word) {
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`;
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;

  return `${word}s`;
}

/** Longer words get both spellings, "visited" and "visitted": wrong ones have no counts. */
function regularVerbForms(word) {
  const forms = [plural(word)];

  if (/^[^aeiou]*(?:qu)?[aeiou][^aeiouwxy]$/.test(word)) {
    /* Only doubled: "hoped" is a form of "hope", not of "hop". */
    forms.push(`${word}${word.at(-1)}ed`, `${word}${word.at(-1)}ing`);
  } else if (word.endsWith("e")) {
    forms.push(`${word}d`, /[eyo]e$/.test(word) ? `${word}ing` : `${word.slice(0, -1)}ing`);
  } else if (/[^aeiou]y$/.test(word)) {
    forms.push(`${word.slice(0, -1)}ied`, `${word}ing`);
  } else {
    forms.push(`${word}ed`, `${word}ing`);

    if (/[aeiou][^aeiouwxy]$/.test(word)) {
      forms.push(`${word}${word.at(-1)}ed`, `${word}${word.at(-1)}ing`);
    }
  }

  return forms;
}
