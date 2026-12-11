/** A printed page holds about this many words; used to express reading as pages. */
export const WORDS_PER_PAGE = 250;

/** Counts the words of a text (any run of non-space characters). */
export function countWords(text) {
  return (text.match(/\S+/gu) || []).length;
}

/** Counts the characters of a text without any whitespace. */
export function countChars(text) {
  return text.replace(/\s/gu, "").length;
}

/** Converts a word count into pages, rounded to one decimal. */
export function pagesFromWords(words) {
  return Math.round((words / WORDS_PER_PAGE) * 10) / 10;
}

/** Formats seconds as "45 s", "12 min" or "1 h 05 min". */
export function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

const TIME_PARTS = [
  { key: "read_seconds", label: "Reading", className: "is-read" },
  { key: "study_seconds", label: "Study", className: "is-study" },
  { key: "trainer_seconds", label: "Trainer", className: "is-trainer" },
];

/**
 * What the progress chart can show. `parts` are the stacked segments of one day's bar;
 * add an entry here to put a new measure on the chart.
 */
export const METRICS = {
  time: {
    label: "Time",
    parts: TIME_PARTS,
    format: formatDuration,
  },
  pages: {
    label: "Pages read",
    parts: [{ key: "words_read", label: "Pages", className: "is-read", convert: pagesFromWords }],
    format: (value) => `${value} ${value === 1 ? "page" : "pages"}`,
  },
  chars: {
    label: "Characters",
    parts: [
      { key: "chars_read", label: "Read", className: "is-read" },
      { key: "chars_scanned", label: "Scanned", className: "is-trainer" },
    ],
    format: (value) => `${value.toLocaleString("en-US")} characters`,
  },
  reviews: {
    label: "Reviews",
    parts: [{ key: "reviews", label: "Reviews", className: "is-study" }],
    format: (value) => `${value} ${value === 1 ? "review" : "reviews"}`,
  },
  words: {
    label: "New words",
    parts: [{ key: "new_words", label: "New words", className: "is-trainer" }],
    format: (value) => `${value} new ${value === 1 ? "word" : "words"}`,
  },
};

/** Splits one day into the stacked parts of the chosen metric. */
export function dayParts(day, metric) {
  return METRICS[metric].parts.map((part) => ({
    ...part,
    value: part.convert ? part.convert(day[part.key]) : day[part.key],
  }));
}

/** Sums a metric over a list of days. */
export function metricTotal(days, metric) {
  const total = days.reduce(
    (sum, day) => sum + dayParts(day, metric).reduce((daySum, part) => daySum + part.value, 0),
    0,
  );
  return Math.round(total * 10) / 10;
}
