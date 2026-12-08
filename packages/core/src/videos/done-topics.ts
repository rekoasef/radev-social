// Which topics already have a video, so "Nuevo video" does not offer them again. Two texts about the
// same story rarely match letter by letter: they are compared by their meaningful words.

/** Words that say nothing about which story it is. */
const FILLER = new Set(
  (
    "a al algo ano anos aquel asi cada como con contra cual cuando de del desde donde dos el ella " +
    "en entre era es esa ese eso esta este esto fue ha habia hace hasta hay historia caso real " +
    "misterio video la las le les lo los mas mientras muy nadie ni no nunca o otra otro para pero " +
    "por porque que quien se sin sobre solo son su sus tan todo todos tres tras un una unas uno " +
    "unos y ya"
  ).split(" "),
);

/** Share of the shorter text's words that both must have. */
const SAME_TOPIC_RATIO = 0.6;
const SAME_TOPIC_MIN_SHARED = 3;

function words(text: string): Set<string> {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return new Set((plain.match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !FILLER.has(w)));
}

const isYear = (word: string) => /^(1\d|20)\d\d$/.test(word);

export function isSameTopic(a: string, b: string): boolean {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.size - y.size) as [
    Set<string>,
    Set<string>,
  ];
  if (short.size === 0) return false;
  // The same place or person in another year is another story.
  const years = [...short].filter(isYear);
  if (years.length > 0 && [...long].some(isYear) && !years.some((y) => long.has(y))) return false;
  const shared = [...short].filter((w) => long.has(w)).length;
  // A name on its own ("Tutankamón", "D.B. Cooper"): all of it has to be there.
  if (short.size < SAME_TOPIC_MIN_SHARED) return shared === short.size;
  return shared >= SAME_TOPIC_MIN_SHARED && shared / short.size >= SAME_TOPIC_RATIO;
}

export function isDoneTopic(topic: string, done: readonly string[]): boolean {
  return done.some((other) => isSameTopic(topic, other));
}

/** The topics and titles of the videos that count as made: a discarded one does not. */
export function madeVideoTopics(
  videos: readonly { stage: string; topic: string; title: string | null }[],
): string[] {
  return videos
    .filter((video) => video.stage !== "archived")
    .flatMap((video) => (video.title ? [video.title, video.topic] : [video.topic]));
}
