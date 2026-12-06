import type {
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionVariantType,
} from '../types';

export interface CuratedPracticeQuestion {
  id: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  question: string;
  section?: string | null;
  passageGroupId?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  year?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  variant?: QuestionVariantType;
  parentQuestionId?: string | null;
  contentHash?: string | null;
  appearedYears?: number[];
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  answer: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
}

export const SUBJECT_SHORT_LABELS: Record<string, string> = {
  'English Language': 'English',
  Mathematics: 'Mathematics',
  Physics: 'Physics',
  Chemistry: 'Chemistry',
  Biology: 'Biology',
  Economics: 'Economics',
  Government: 'Government',
  'Literature-in-English': 'Literature',
  Commerce: 'Commerce',
  Geography: 'Geography',
  'Agricultural Science': 'Agric Science',
  'Christian Religious Studies': 'CRS',
  'Islamic Religious Studies': 'IRS',
  'Financial Accounting': 'Accounting',
  History: 'History',
  Yoruba: 'Yoruba',
  Igbo: 'Igbo',
  Hausa: 'Hausa',
  Music: 'Music',
  'Fine Art': 'Fine Art',
  French: 'French',
  Arabic: 'Arabic',
  'Home Economics': 'Home Econ',
};

export function getShortSubjectLabel(canonical: string): string {
  return SUBJECT_SHORT_LABELS[canonical] || canonical;
}

export const CURATED_STARTER_QUESTIONS: CuratedPracticeQuestion[] = [
  {
    id: 'SABI-CHM-PT-1',
    subjectCanonical: 'Chemistry',
    subjectLabel: 'Chemistry',
    topicLabel: 'Periodic table',
    question: 'Which of these elements is a noble gas?',
    options: {
      A: 'Nitrogen',
      B: 'Argon',
      C: 'Chlorine',
      D: 'Oxygen',
    },
    answer: 'B',
    explanationShort:
      'Argon is in Group 18: a full outer shell of 8 electrons, so it hardly reacts.',
    explanationFull:
      'Argon (Ar, atomic number 18) belongs to Group 18 (Group 0) of the periodic table. Because its valence shell already holds 8 electrons (a stable octet), it is chemically inert under normal conditions.',
    explanationPidgin:
      'Argon dey Group 18 — im outer shell full with 8 electrons already, so e no dey rush react with anything.',
  },
  {
    id: 'SABI-CHM-PT-2',
    subjectCanonical: 'Chemistry',
    subjectLabel: 'Chemistry',
    topicLabel: 'Periodic table',
    question: 'As you move from left to right across Period 3, atomic radius generally:',
    options: {
      A: 'Decreases',
      B: 'Increases',
      C: 'Remains constant',
      D: 'Doubles at Group 14',
    },
    answer: 'A',
    explanationShort:
      'More protons pull the same electron shell tighter toward the nucleus, shrinking the atom.',
    explanationFull:
      'Across a period, electrons are added to the same principal energy level while nuclear charge increases by +1 per step. Stronger electrostatic attraction pulls the outer electrons closer, reducing atomic radius.',
    explanationPidgin:
      'As you waka go right across a period, more protons dey pull the same shell closer to the center, so the atom dey small pass.',
  },
  {
    id: 'SABI-ENG-ANT-1',
    subjectCanonical: 'English Language',
    subjectLabel: 'English',
    topicLabel: 'Antonyms',
    question: 'Choose the word opposite in meaning to "ephemeral" in: Fame is often ephemeral.',
    options: {
      A: 'Brief',
      B: 'Permanent',
      C: 'Fragile',
      D: 'Sudden',
    },
    answer: 'B',
    explanationShort:
      '"Ephemeral" means lasting for a very short time, so its exact opposite is "permanent".',
    explanationFull:
      '"Ephemeral" describes something short-lived or fleeting (like morning dew). "Brief", "fragile", and "sudden" lean similar, while "permanent" means lasting indefinitely.',
    explanationPidgin:
      'Ephemeral mean thing wey no dey last long. The direct opposite na permanent — thing wey dey stay.',
  },
  {
    id: 'SABI-PHY-UNI-1',
    subjectCanonical: 'Physics',
    subjectLabel: 'Physics',
    topicLabel: 'Units',
    question: 'Which of the following is the SI derived unit of electrical resistance?',
    options: {
      A: 'Coulomb',
      B: 'Volt',
      C: 'Ohm',
      D: 'Watt',
    },
    answer: 'C',
    explanationShort:
      'Resistance R = V / I is measured in ohms (Ω), equal to one volt per ampere.',
    explanationFull:
      'By Ohm’s law (R = V / I), electrical resistance is measured in ohms (Ω). Coulomb is charge, Volt is potential difference, and Watt is power.',
    explanationPidgin:
      'Na Ohm (Ω) dem dey use measure electrical resistance — Volt divide by Ampere.',
  },
  {
    id: 'SABI-MTH-LOG-1',
    subjectCanonical: 'Mathematics',
    subjectLabel: 'Mathematics',
    topicLabel: 'Logarithms',
    question: 'Evaluate log₁₀(1000) + log₁₀(0.01).',
    options: {
      A: '5',
      B: '1',
      C: '-1',
      D: '2',
    },
    answer: 'B',
    explanationShort: 'log₁₀(1000) = 3 and log₁₀(0.01) = -2, so 3 + (-2) = 1.',
    explanationFull:
      'Write each term as a power of 10: 1000 = 10³ so log₁₀(1000) = 3, and 0.01 = 10⁻² so log₁₀(0.01) = -2. Adding them gives 3 + (-2) = 1.',
    explanationPidgin:
      '1000 na 10 raise to 3 (so log na 3), 0.01 na 10 raise to minus 2 (so log na -2). 3 plus -2 give you 1.',
  },
  {
    id: 'SABI-CHM-PT-3',
    subjectCanonical: 'Chemistry',
    subjectLabel: 'Chemistry',
    topicLabel: 'Periodic table',
    question: 'Which halogen is the most electronegative element in the periodic table?',
    options: {
      A: 'Chlorine',
      B: 'Bromine',
      C: 'Iodine',
      D: 'Fluorine',
    },
    answer: 'D',
    explanationShort:
      'Fluorine has a tiny radius and 7 valence electrons, giving it the strongest pull on bonding electrons.',
    explanationFull:
      'Electronegativity increases up a group and across a period toward Group 17. Fluorine sits at the top right of the reactive elements (Pauling value 4.0), making it the most electronegative element.',
    explanationPidgin:
      'Fluorine small well-well and e need just one electron to complete im shell, so na im dey drag electron pass every other element.',
  },
  {
    id: 'SABI-ENG-ANT-2',
    subjectCanonical: 'English Language',
    subjectLabel: 'English',
    topicLabel: 'Antonyms',
    question: 'Choose the word opposite in meaning to "meticulous" in: She kept meticulous records.',
    options: {
      A: 'Careless',
      B: 'Detailed',
      C: 'Thorough',
      D: 'Orderly',
    },
    answer: 'A',
    explanationShort:
      '"Meticulous" means showing extreme care for details; its opposite is "careless".',
    explanationFull:
      'A meticulous person checks every tiny detail carefully. "Detailed", "thorough", and "orderly" are near-synonyms, leaving "careless" as the true antonym.',
    explanationPidgin:
      'Meticulous person dey check every tiny detail sharply. Opposite of dat one na careless.',
  },
  {
    id: 'SABI-PHY-UNI-2',
    subjectCanonical: 'Physics',
    subjectLabel: 'Physics',
    topicLabel: 'Units',
    question: 'Which of these physical quantities is a vector quantity?',
    options: {
      A: 'Mass',
      B: 'Temperature',
      C: 'Displacement',
      D: 'Energy',
    },
    answer: 'C',
    explanationShort:
      'Displacement has both magnitude and a specific direction, making it a vector.',
    explanationFull:
      'Scalar quantities (mass, temperature, energy) have magnitude only. Displacement specifies both how far and in which direction an object moved, so it is a vector.',
    explanationPidgin:
      'Vector get both size and direction. Displacement dey tell you how far you move AND which side you face.',
  },
  {
    id: 'SABI-MTH-LOG-2',
    subjectCanonical: 'Mathematics',
    subjectLabel: 'Mathematics',
    topicLabel: 'Logarithms',
    question: 'If log₂(x) = 5, what is the value of x?',
    options: {
      A: '10',
      B: '25',
      C: '32',
      D: '64',
    },
    answer: 'C',
    explanationShort: 'Convert log₂(x) = 5 to index form: x = 2⁵ = 32.',
    explanationFull:
      'By the definition of a logarithm, log_b(x) = y is equivalent to x = b^y. Here b = 2 and y = 5, so x = 2⁵ = 32.',
    explanationPidgin: 'Carry the base 2 raise am to power 5: 2 × 2 × 2 × 2 × 2 = 32.',
  },
  {
    id: 'SABI-CHM-PT-4',
    subjectCanonical: 'Chemistry',
    subjectLabel: 'Chemistry',
    topicLabel: 'Periodic table',
    question: 'Elements in Group 1 of the periodic table are collectively called:',
    options: {
      A: 'Alkali metals',
      B: 'Alkaline earth metals',
      C: 'Transition metals',
      D: 'Lanthanides',
    },
    answer: 'A',
    explanationShort:
      'Group 1 metals (Li, Na, K...) react vigorously with water to form alkaline hydroxides.',
    explanationFull:
      'Group 1 elements (excluding hydrogen) are known as alkali metals because they react rapidly with water to produce strong alkalis (metal hydroxides) and hydrogen gas.',
    explanationPidgin:
      'Group 1 metals like Sodium and Potassium na Alkali metals because once dem touch water, dem dey form strong alkali sharp-sharp.',
  },
  {
    id: 'SABI-BIO-CELL-1',
    subjectCanonical: 'Biology',
    subjectLabel: 'Biology',
    topicLabel: 'Cell biology',
    question: 'Which organelle is primarily responsible for cellular respiration and ATP production?',
    options: {
      A: 'Mitochondrion',
      B: 'Golgi apparatus',
      C: 'Lysosome',
      D: 'Chloroplast',
    },
    answer: 'A',
    explanationShort: 'Mitochondria oxidize glucose during aerobic respiration to generate ATP.',
    explanationFull:
      'The mitochondrion is the powerhouse of eukaryotic cells because its inner membrane (cristae) houses enzymes for oxidative phosphorylation and ATP synthesis.',
    explanationPidgin: 'Na Mitochondrion be the power station of cell — na im dey cook ATP energy from food.',
  },
  {
    id: 'SABI-ECO-DMD-1',
    subjectCanonical: 'Economics',
    subjectLabel: 'Economics',
    topicLabel: 'Demand and supply',
    question: 'When the price of garri falls and the quantity demanded rises, this illustrates:',
    options: {
      A: 'The law of demand',
      B: 'The law of supply',
      C: 'Diminishing marginal returns',
      D: 'Consumer equilibrium',
    },
    answer: 'A',
    explanationShort: 'Ceteris paribus, lower price leads to higher quantity demanded (inverse relationship).',
    explanationFull:
      'The law of demand states that, holding other factors constant, the lower the price of a commodity, the greater the quantity consumers are willing and able to buy.',
    explanationPidgin: 'Once price drop, people go buy more — dat inverse movement na the Law of Demand.',
  },
  {
    id: 'SABI-GOV-FED-1',
    subjectCanonical: 'Government',
    subjectLabel: 'Government',
    topicLabel: 'Nigerian federalism',
    question: 'Which colonial constitution officially introduced federalism into Nigeria in 1954?',
    options: {
      A: 'Lyttleton Constitution',
      B: 'Clifford Constitution',
      C: 'Richards Constitution',
      D: 'Macpherson Constitution',
    },
    answer: 'A',
    explanationShort: 'The 1954 Lyttleton Constitution established formal federal division of powers in Nigeria.',
    explanationFull:
      'Oliver Lyttleton’s 1954 Constitution separated central and regional legislative lists (Exclusive, Concurrent, Residual), formally making Nigeria a federation.',
    explanationPidgin: 'Na Lyttleton Constitution of 1954 officially share power between central and regional government start federalism for Nigeria.',
  },
  {
    id: 'SABI-LIT-FIG-1',
    subjectCanonical: 'Literature-in-English',
    subjectLabel: 'Literature',
    topicLabel: 'Literary devices',
    question: '"The sun smiled down on the village harvest" is an example of:',
    options: {
      A: 'Personification',
      B: 'Oxymoron',
      C: 'Alliteration',
      D: 'Onomatopoeia',
    },
    answer: 'A',
    explanationShort: 'Giving a human quality ("smiled") to the sun is personification.',
    explanationFull:
      'Personification attributes human actions, feelings, or qualities to inanimate objects or abstract concepts.',
    explanationPidgin: 'Sun no get mouth to smile — once dem give non-human thing human action like that, na Personification.',
  },
  {
    id: 'SABI-COM-TRD-1',
    subjectCanonical: 'Commerce',
    subjectLabel: 'Commerce',
    topicLabel: 'Home and foreign trade',
    question: 'A document issued by a shipmaster acknowledging receipt of goods for shipment is the:',
    options: {
      A: 'Bill of lading',
      B: 'Pro forma invoice',
      C: 'Credit note',
      D: 'Consular invoice',
    },
    answer: 'A',
    explanationShort: 'A bill of lading serves as receipt, contract of carriage, and document of title.',
    explanationFull:
      'In international sea trade, the carrier issues a Bill of Lading confirming the cargo condition, destination, and ownership title.',
    explanationPidgin: 'For sea shipping, the paper wey ship captain sign to confirm say your goods enter boat safe na Bill of Lading.',
  },
  {
    id: 'SABI-GEO-CLM-1',
    subjectCanonical: 'Geography',
    subjectLabel: 'Geography',
    topicLabel: 'Weather and climate',
    question: 'Which instrument is used to measure atmospheric pressure?',
    options: {
      A: 'Barometer',
      B: 'Anemometer',
      C: 'Hygrometer',
      D: 'Rain gauge',
    },
    answer: 'A',
    explanationShort: 'A barometer measures air pressure (in millibars or hectopascals).',
    explanationFull:
      'A barometer measures atmospheric pressure; an anemometer measures wind speed, and a hygrometer measures relative humidity.',
    explanationPidgin: 'Barometer dey measure air pressure, anemometer na wind speed, hygrometer na humidity.',
  },
  {
    id: 'SABI-ACC-REC-1',
    subjectCanonical: 'Financial Accounting',
    subjectLabel: 'Accounting',
    topicLabel: 'Double entry & ledgers',
    question: 'A cheque received by a firm and deposited, but not yet credited by the bank, is called:',
    options: {
      A: 'Uncredited cheque',
      B: 'Unpresented cheque',
      C: 'Dishonoured cheque',
      D: 'Standing order',
    },
    answer: 'A',
    explanationShort: 'Debited in the cash book already, but still awaiting clearing in the bank statement.',
    explanationFull:
      'An uncredited cheque has been recorded as a receipt in the business cash book and lodged at the bank, yet has not cleared onto the bank statement by reconciliation date.',
    explanationPidgin: 'You don carry cheque go bank and write am inside your cash book, but bank never add the money enter your account — na Uncredited cheque.',
  },
  {
    id: 'SABI-CRS-GOS-1',
    subjectCanonical: 'Christian Religious Studies',
    subjectLabel: 'CRS',
    topicLabel: 'Synoptic Gospels',
    question: 'Which river did John the Baptist baptize Jesus Christ in?',
    options: {
      A: 'River Jordan',
      B: 'River Nile',
      C: 'River Euphrates',
      D: 'River Kishon',
    },
    answer: 'A',
    explanationShort: 'According to the Gospels, Jesus came from Galilee to the Jordan to be baptized by John.',
    explanationFull:
      'Matthew 3:13–17 records that John the Baptist baptized Jesus in the River Jordan, where the Spirit descended like a dove.',
    explanationPidgin: 'Na inside River Jordan John the Baptist baptize Jesus.',
  },
  {
    id: 'SABI-IRS-QUR-1',
    subjectCanonical: 'Islamic Religious Studies',
    subjectLabel: 'IRS',
    topicLabel: 'Quranic revelation',
    question: 'Through which angel was the Glorious Qur’an revealed to Prophet Muhammad (SAW)?',
    options: {
      A: 'Angel Jibril (AS)',
      B: 'Angel Mikail (AS)',
      C: 'Angel Israfil (AS)',
      D: 'Angel Izrail (AS)',
    },
    answer: 'A',
    explanationShort: 'Angel Jibril (Gabriel) delivered the divine revelation (Wahy), starting at Cave Hira.',
    explanationFull:
      'Prophet Muhammad (SAW) received the first verses of Surah Al-Alaq through Angel Jibril (AS) in Cave Hira during Ramadan.',
    explanationPidgin: 'Na Angel Jibril (AS) bring the Qur’an revelation come meet Prophet Muhammad (SAW) for Cave Hira.',
  },
  {
    id: 'SABI-AGR-SOIL-1',
    subjectCanonical: 'Agricultural Science',
    subjectLabel: 'Agric Science',
    topicLabel: 'Soil fertility',
    question: 'Which soil type retains the most water and becomes sticky when wet due to tiny pore spaces?',
    options: {
      A: 'Clay soil',
      B: 'Sandy soil',
      C: 'Loamy soil',
      D: 'Gravel soil',
    },
    answer: 'A',
    explanationShort: 'Clay particles are microscopic and tightly packed, creating high water-holding capacity.',
    explanationFull:
      'Clay soil has fine mineral particles with micropores that hold water strongly and resist drainage, making it plastic and sticky when wet.',
    explanationPidgin: 'Clay soil get very tiny grains wey dey hold water tight pass sand, so e dey gum hand when wet.',
  },
  {
    id: 'SABI-HIS-PRE-1',
    subjectCanonical: 'History',
    subjectLabel: 'History',
    topicLabel: 'Pre-Colonial Nigerian History',
    question: 'In the pre-colonial Oyo Empire, which council of seven kingmakers acted as a constitutional check on the Alaafin?',
    options: {
      A: 'The Oyo Mesi',
      B: 'The Ekpe Society',
      C: 'The Council of Emirs',
      D: 'The Aro Confederacy',
    },
    answer: 'A',
    explanationShort: 'The Oyo Mesi, headed by the Bashorun, checked the Alaafin’s authority.',
    explanationFull:
      'In the pre-colonial Oyo political system, the Oyo Mesi (led by the Bashorun) elected the Alaafin and could reject a tyrannical ruler through the symbolic presentation of an empty calabash.',
    explanationPidgin: 'Na Oyo Mesi (under Bashorun) dey balance the power of Alaafin for old Oyo Empire.',
  },
  {
    id: 'SABI-YOR-PHO-1',
    subjectCanonical: 'Yoruba',
    subjectLabel: 'Yoruba',
    topicLabel: 'Yoruba Phonology & Orthography',
    question: 'Mélòó ni fáwẹ̀lì àránmúpè (nasal vowels) tó wà nínú èdè Yorùbá?',
    options: {
      A: 'Márùn-ún (5)',
      B: 'Méje (7)',
      C: 'Méjìlá (12)',
      D: 'Mẹ́ta (3)',
    },
    answer: 'A',
    explanationShort: 'Standard Yoruba has five nasal vowels: an, ẹn, in, ọn, and un.',
    explanationFull:
      'Yoruba phonology distinguishes seven oral vowels (a, e, ẹ, i, o, ọ, u) and five standard nasal vowels (an, ẹn, in, ọn, un).',
    explanationPidgin: 'Yoruba get five nasal vowels (fáwẹ̀lì àránmúpè): an, ẹn, in, ọn, and un.',
  },
  {
    id: 'SABI-IGB-PHO-1',
    subjectCanonical: 'Igbo',
    subjectLabel: 'Igbo',
    topicLabel: 'Igbo Phonology & Orthography',
    question: 'N’ime mkpụrụ edemede Igbo (Ọnwụ Orthography), ụdaume (vowels) dị ole?',
    options: {
      A: 'Asatọ (8)',
      B: 'Ise (5)',
      C: 'Iri (10)',
      D: 'Isii (6)',
    },
    answer: 'A',
    explanationShort: 'The standard Ọnwụ Igbo orthography contains 8 vowels divided into two harmony sets.',
    explanationFull:
      'Standard Igbo uses 8 vowels (a, e, i, ị, o, ọ, u, ụ) grouped into two vowel-harmony sets: heavy/light (ụdaume arọ na ụdaume mfe).',
    explanationPidgin: 'Standard Ọnwụ Igbo alphabet get 8 vowels divided into two harmony groups.',
  },
  {
    id: 'SABI-HAU-PHO-1',
    subjectCanonical: 'Hausa',
    subjectLabel: 'Hausa',
    topicLabel: 'Hausa Grammar & Syntax',
    question: 'A cikin nahawun Hausa, wane nau’in kalma ne ke bayyana aiki ko yanayi (verb)?',
    options: {
      A: 'Aikatau',
      B: 'Suna',
      C: 'Siffa',
      D: 'Wakilin Suna',
    },
    answer: 'A',
    explanationShort: 'In Hausa grammar, "Aikatau" means verb, while "Suna" is noun.',
    explanationFull:
      'In Hausa parts of speech: Aikatau = Verb, Suna = Noun, Wakilin Suna = Pronoun, and Siffa = Adjective.',
    explanationPidgin: 'Inside Hausa grammar, Aikatau mean Verb (action word), while Suna na Noun.',
  },
  {
    id: 'SABI-MUS-RUD-1',
    subjectCanonical: 'Music',
    subjectLabel: 'Music',
    topicLabel: 'Rudiments & Music Notation',
    question: 'How many quavers are equivalent in duration to one dotted minim?',
    options: {
      A: '6 quavers',
      B: '4 quavers',
      C: '3 quavers',
      D: '8 quavers',
    },
    answer: 'A',
    explanationShort: 'A dotted minim equals 3 crotchets = 6 quavers.',
    explanationFull:
      'A minim equals 2 crotchets. Adding a dot increases its value by half (1 crotchet), giving 3 crotchets. Since 1 crotchet = 2 quavers, a dotted minim equals 6 quavers.',
    explanationPidgin: 'Dotted minim carry 3 beats (3 crotchets), and each crotchet na 2 quavers — so na 6 quavers.',
  },
  {
    id: 'SABI-ART-DES-1',
    subjectCanonical: 'Fine Art',
    subjectLabel: 'Fine Art',
    topicLabel: 'Drawing, Painting & Colour Theory',
    question: 'Which pair forms the three primary colours in subtractive pigment mixing (painting)?',
    options: {
      A: 'Red, Yellow, and Blue',
      B: 'Orange, Green, and Violet',
      C: 'Red, Green, and Black',
      D: 'Yellow, Cyan, and White',
    },
    answer: 'A',
    explanationShort: 'Red, Yellow, and Blue are the traditional primary colours in fine-art painting.',
    explanationFull:
      'In traditional pigment colour theory, Red, Yellow, and Blue cannot be mixed from other pigments and serve as the primary base for secondary colours (Orange, Green, Violet).',
    explanationPidgin: 'For painting pigment mixing, Red, Yellow, and Blue na the three primary colours.',
  },
  {
    id: 'SABI-FRN-GRM-1',
    subjectCanonical: 'French',
    subjectLabel: 'French',
    topicLabel: 'French Grammar, Tenses & Agreement',
    question: 'Choisissez la forme correcte du verbe : « Nous ______ au lycée chaque matin. »',
    options: {
      A: 'allons',
      B: 'allez',
      C: 'vont',
      D: 'vais',
    },
    answer: 'A',
    explanationShort: 'With "nous", the present tense conjugation of "aller" is "nous allons".',
    explanationFull:
      'In the present indicative of the irregular verb "aller": je vais, tu vas, il/elle va, nous allons, vous allez, ils/elles vont.',
    explanationPidgin: 'With "Nous" (we), French verb "aller" dey take "allons" — "Nous allons".',
  },
  {
    id: 'SABI-ARB-GRM-1',
    subjectCanonical: 'Arabic',
    subjectLabel: 'Arabic',
    topicLabel: 'Arabic Grammar (Nahw & Sarf)',
    question: 'In Arabic grammar (النحو), what is the default vowel case ending (حركة) of the subject (الفاعل)?',
    options: {
      A: 'Raf‘ (الرفع / Ḍammah)',
      B: 'Naṣb (النصب / Fatḥah)',
      C: 'Jarr (الجر / Kasrah)',
      D: 'Jazm (الجزم / Sukūn)',
    },
    answer: 'A',
    explanationShort: 'The grammatical subject (Al-Fā‘il) is always in the nominative case (Marfū‘).',
    explanationFull:
      'In classical Arabic syntax (Nahw), the doer of a verb (الفاعل) takes the nominative case (Raf‘), typically marked by Ḍammah on singular nouns.',
    explanationPidgin: 'For Arabic grammar (Nahw), the subject/doer (Al-Fa‘il) always dey stay in Raf‘ (Marfu‘ / Dammah).',
  },
  {
    id: 'SABI-HEC-NUT-1',
    subjectCanonical: 'Home Economics',
    subjectLabel: 'Home Economics',
    topicLabel: 'Food, Nutrition & Meal Planning',
    question: 'Which deficiency disease results primarily from severe lack of Vitamin C (ascorbic acid) in the diet?',
    options: {
      A: 'Scurvy',
      B: 'Rickets',
      C: 'Goitre',
      D: 'Kwashiorkor',
    },
    answer: 'A',
    explanationShort: 'Vitamin C deficiency causes scurvy (bleeding gums and slow wound healing).',
    explanationFull:
      'Scurvy is caused by insufficient Vitamin C, which is essential for collagen synthesis. Rickets is linked to Vitamin D/calcium, goitre to iodine, and kwashiorkor to protein deficiency.',
    explanationPidgin: 'If person no dey chop enough Vitamin C (citrus/fruits), e fit cause Scurvy (bleeding gums).',
  },
];

export function getCuratedStarterQuestions(): CuratedPracticeQuestion[] {
  return CURATED_STARTER_QUESTIONS;
}
