# Changelog

## [1.4.0] - 2026-12-31

### Features

- `type: "all"` mixes nouns and verbs with adjectives, adverbs and function words, the way they mix in real texts
- `MAX_ALL_WORDS` is the size of this dictionary

The default type is still `"nouns-and-verbs"`.

## [1.3.0] - 2026-12-30

### Changed

- New dictionary: 6000 nouns and 2000 verbs instead of 2886 and 609. The old lists came from a free sample with every tenth word of the source, so common words like "people", "time" and "house" were missing
- Words are ranked by frequency in books since 2000, from Google Books Ngrams
- Profanity, slurs and drug names are removed
- A word is in one list only, so a text no longer repeats it

`frequencyThreshold` is relative to the dictionary size, so the same value now gives a larger pool of more common words.

## [1.2.0] - 2026-04-05

### Features

- `ngrams` — array of substrings; words containing each n-gram are preferentially included using decreasing weights (`N, N-1, …, 1`), so the first n-gram gets the most representation; empty slots are backfilled with unrestricted words

## [1.1.0] - 2026-04-05

### Features

- `excludeWords` — array of words to exclude from the generated text; replacements are drawn from the remaining dictionary so the requested `numberOfWords` count is still met

## [1.0.0] - 2026-03-28

Initial release.

### Features

- `gentext(options?)` — generates a space-separated string of random English words
- Word type selection: `"nouns"`, `"verbs"`, or `"nouns-and-verbs"` (default)
- `numberOfWords` — number of words to return (default: `25`)
- `frequencyThreshold` — restricts the pool to high-frequency words (`0`–`1`, default: `1`)
- `nounToVerbRatio` — controls the noun/verb mix in `"nouns-and-verbs"` mode (default: `0.5`)
- Built-in noun and verb dictionaries with exported `MAX_NOUNS`, `MAX_VERBS`, `MAX_WORDS` constants
- Full TypeScript support with exported `ITextGenerationOptions` and `TTextGenerationType`
- ESM-only package
