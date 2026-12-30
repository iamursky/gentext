# gentext

Generates random English words ranked by how often they appear in books since 2000. Useful for typing practice, placeholder content, and testing.

## Install

```sh
npm install gentext
```

## Usage

```ts
import gentext from "gentext";

// 25 random words with default settings
gentext();

// 10 nouns only, drawn from the full dictionary
gentext({
  numberOfWords: 10,
  type: "nouns",
  frequencyThreshold: 0,
});

// 40 words, 80% nouns
gentext({
  numberOfWords: 40,
  nounToVerbRatio: 0.8,
});

// 25 of the most common words of any type
gentext({
  type: "all",
  frequencyThreshold: 0.95,
});

// 25 words weighted toward words containing "an" or "in"
gentext({
  ngrams: ["an", "in"],
});
```

## Options

| Option               | Type                                          | Default             | Description                                                                                                                             |
| -------------------- | --------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `type`               | `"nouns"` \| `"verbs"` \| `"nouns-and-verbs"` \| `"all"` | `"nouns-and-verbs"` | Which word types to include. `"all"` also has adjectives, adverbs and function words.                                                                                                            |
| `numberOfWords`      | `number`                                      | `25`                | Number of words to return (capped at the pool size — see below).                                                                        |
| `frequencyThreshold` | `number` (0–1)                                | `1`                 | Controls how much the word pool is restricted to high-frequency words. `1` = only the most frequent words; `0` = the entire dictionary. |
| `nounToVerbRatio`    | `number` (0–1)                                | `0.5`               | Noun-to-verb ratio when `type` is `"nouns-and-verbs"`. Higher values produce more nouns.                                                |
| `excludeWords`       | `string[]`                                    | `[]`                | Words to exclude from the output. Replacements are drawn from the remaining dictionary so `numberOfWords` is still met.                 |
| `ngrams`             | `string[]`                                    | `[]`                | Substrings to prioritise. Words containing each n-gram are weighted `N, N-1, …, 1` so the first n-gram gets the most representation. Empty slots are backfilled with unrestricted words. |

## Word limits

The built-in dictionaries contain a finite number of words:

| Constant    | Value | Available when `type` is |
| ----------- | ----- | ------------------------ |
| `MAX_NOUNS` | 6 000 | `"nouns"`                |
| `MAX_VERBS` | 2 000 | `"verbs"`                |
| `MAX_WORDS` | 8 000 | `"nouns-and-verbs"`      |
| `MAX_ALL_WORDS` | 10 682 | `"all"` |

If `numberOfWords` exceeds the available pool, the output is silently capped at the pool size. You can import the constants to check or enforce limits in your own code:

```ts
import gentext, { MAX_ALL_WORDS, MAX_NOUNS, MAX_VERBS, MAX_WORDS } from "gentext";
```

## Data source

The dictionary is built from open data only:

- **Frequency and part of speech:** [Google Books Ngram Viewer](https://books.google.com/ngrams), American English and English Fiction, books from 2000 to 2019. A word ranks high only if it is common in both.
- **List of nouns, verbs, adjectives and adverbs:** [Open English WordNet](https://en-word.net/) 2025. Function words are listed by hand in [`function-words.json`](scripts/dictionary/function-words.json).
- **Spelling:** [SCOWL](http://wordlist.aspell.net/) up to level 60, American English.

Each word is in its base form and belongs to one list only, the one it is used in more often. Profanity, slurs and other words that do not fit a practice text are listed in [`exclude.json`](scripts/dictionary/exclude.json).

To rebuild the dictionary, run `npm run build:dictionary`. The first run streams about 5.5 GB.

## License

[MIT](license)

The licenses of the dictionary sources are in [third-party-notices.md](third-party-notices.md).
