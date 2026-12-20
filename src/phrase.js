// "You're absolutely right" in the languages people use with agents. Only the strong form, as in the meme: a plain "you're right" is not counted.
// Other words in any language: agent-universe count "...". A space stands for any white space.
export const RIGHT = {
  en: "you(?:['’]| a)re (?:absolutely|completely|totally|entirely) right",
  ru: '(?:ты|вы) (?:абсолютно|совершенно|полностью) прав[аы]?',
  uk: '(?:ти|ви) (?:абсолютно|цілком|повністю) (?:прав[аі]?|маєте? рацію|маєш рацію)',
  bg: '(?:(?:напълно|абсолютно) (?:си|сте)|(?:си|сте) (?:напълно|абсолютно)) прав[аи]?',
  sr: '(?:(?:potpuno|apsolutno|sasvim) (?:si|ste)|(?:si|ste) (?:potpuno|apsolutno|sasvim)) u pravu|(?:(?:потпуно|апсолутно|сасвим) (?:си|сте)|(?:си|сте) (?:потпуно|апсолутно|сасвим)) у праву',
  pl: '(?:masz|macie|ma pani?) (?:absolutną|całkowitą|pełną|absolutnie|całkowicie) rację',
  cs: '(?:máš|máte) (?:naprostou|absolutní|úplnou) pravdu',
  sk: '(?:máš|máte) (?:úplnú|absolútnu) pravdu',
  de: '(?:du hast|hast du|sie haben|haben sie|ihr habt) (?:absolut|völlig|vollkommen|vollständig|total) recht',
  nl: '(?:(?:je|jij|u) hebt|u heeft|heb je|heeft u) (?:helemaal|absoluut|volkomen|volledig) gelijk',
  sv: '(?:du har|har du) (?:helt|absolut|fullständigt) rätt',
  da: '(?:du har|har du) (?:helt|fuldstændig|fuldstændigt|absolut) ret',
  no: '(?:du har|har du) (?:helt|absolutt|fullstendig) rett',
  fi: 'olet (?:täysin|aivan|ehdottomasti) oikeassa',
  fr: '(?:tu as|vous avez) (?:absolument|tout à fait|entièrement|totalement|parfaitement) raison',
  es: '(?:tienes|tiene|tenés) (?:(?:absolutamente )?toda la|absolutamente|completa|absoluta) razón',
  pt: '(?:você está|estás) (?:absolutamente|completamente|totalmente) (?:cert[oa]|corret[oa])|(?:você tem|tens) (?:toda a|toda|total) razão',
  it: '(?:hai|avete) (?:assolutamente|perfettamente|completamente|pienamente) ragione',
  ro: '(?:ai|aveți) (?:perfectă|absolută|deplină) dreptate',
  hu: '(?:teljesen|abszolút|tökéletesen) igaz(?:ad|a) van',
  el: '(?:έχεις|έχετε) (?:απόλυτο|απολύτως|πλήρες) δίκιο',
  tr: '(?:kesinlikle|tamamen|son derece) haklısın(?:ız)?',
  id: '(?:anda|kamu) (?:sepenuhnya|benar-benar|sangat) benar|(?:anda|kamu) benar sekali',
  vi: 'bạn (?:nói )?(?:hoàn toàn|tuyệt đối) đúng|bạn (?:nói )?đúng hoàn toàn',
  ar: '(?:أنت|انت) (?:محق|على حق) (?:تماما|تمامًا|تماماً)|(?:معك حق|الحق معك) (?:تماما|تمامًا|تماماً)',
  he: '(?:אתה צודק|את צודקת) (?:לגמרי|לחלוטין)|(?:אתה|את) (?:לגמרי|לחלוטין) צודקת?',
  fa: '(?:کاملاً|کاملا) حق با (?:شماست|توست)|حق (?:کاملاً|کاملا) با (?:شماست|توست)',
  hi: 'आप (?:बिल्कुल|बिलकुल|पूरी तरह|पूरी तरह से) सही',
  zh: '[你您](?:说得|說得|说的|說的|是)?(?:完全|绝对|絕對)(?:是)?(?:正确|正確|对的|對的|没错|沒錯)',
  ja: '(?:完全に|まったく|全く|全くもって)(?:おっしゃる|仰る|その)(?:通り|とおり)',
  ko: '(?:말씀이|말이) (?:전적으로|완전히|절대적으로) (?:맞|옳)',
  th: 'คุณ(?:พูด)?ถูก(?:ต้อง)?(?:อย่างแน่นอน|อย่างยิ่ง|ทั้งหมด)',
}

// Right after an opening quote the phrase is quoted, not said. Scripts without spaces have no word edges to check.
const QUOTE = `"'“”‘„«\`「『`, DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const regex = (source, first, last) => new RegExp(`(?<![${QUOTE}${DENSE.test(first) ? '' : '\\p{L}\\p{M}\\p{N}'}])(?:${source.replace(/\s+/g, '\\s+')})${DENSE.test(last) ? '' : '(?![\\p{L}\\p{M}\\p{N}])'}`, 'iu')
const edge = code => /^(zh|ja|ko|th)$/.test(code) ? '字' : 'a'
const dense = Object.entries(RIGHT).filter(([c]) => edge(c) !== 'a'), spaced = Object.entries(RIGHT).filter(([c]) => edge(c) === 'a')
const right = [spaced, dense].map(list => regex(list.map(([, s]) => s).join('|'), edge(list[0][0]), edge(list[0][0])))

const literal = phrase => {
  const s = phrase.normalize('NFC').trim()
  if (!/[\p{L}\p{N}]/u.test(s)) throw new Error(`"${phrase}" has no letters to look for`)
  return regex(s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/['’]/g, "['’]"), s[0], s.at(-1))
}

// Returns a function over the texts of one answer: undefined without text, 0 for nothing found, else one bit per phrase.
export const MOST = 30
export function listen(phrases) {
  if (phrases?.length > MOST) throw new Error(`at most ${MOST} phrases at once`)
  const tests = phrases ? phrases.map(literal).map(r => t => r.test(t)) : [t => right.some(r => r.test(t))]
  return texts => {
    const said = texts.filter(t => typeof t === 'string' && t.trim())
    return said.length ? tests.reduce((bits, test, i) => said.some(test) ? bits | 1 << i : bits, 0) : undefined
  }
}
