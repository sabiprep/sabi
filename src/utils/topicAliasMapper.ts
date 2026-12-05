import { toSubjectSlug } from './questionFingerprinting';

export interface CanonicalTopicDefinition {
  canonicalTopic: string;
  aliases: string[];
  keywords: string[];
}

/**
 * Shared Canonical JAMB Syllabus Topic Alias & Keyword Registry across all 14 core subjects.
 * Bridges differences between UI syllabus cards (`SUBJECT_TOPICS_CATALOG`), ALOC/legacy
 * short labels (`Logarithms`, `Stoichiometry`, `Mechanics`), and generic `Core Syllabus` items.
 */
export const CANONICAL_TOPIC_DEFINITIONS: Record<string, CanonicalTopicDefinition[]> = {
  'english-language': [
    {
      canonicalTopic: 'Antonyms & Synonyms',
      aliases: [
        'antonyms',
        'synonyms',
        'antonyms and synonyms',
        'antonyms & synonyms',
        'opposite in meaning',
        'nearest in meaning',
        'lexis',
        'vocabulary',
      ],
      keywords: ['opposite in meaning', 'nearest in meaning', 'antonym', 'synonym', 'vocabulary'],
    },
    {
      canonicalTopic: 'Comprehension & Summary',
      aliases: [
        'comprehension',
        'summary',
        'comprehension & summary',
        'comprehension and summary',
        'reading comprehension',
        'passage',
        'cloze passage',
      ],
      keywords: ['according to the passage', 'writer suggests', 'passage', 'inferred from the text'],
    },
    {
      canonicalTopic: 'Oral Stress & Intonation',
      aliases: [
        'oral english',
        'oral stress',
        'oral stress & intonation',
        'stress and intonation',
        'vowel sounds',
        'consonant sounds',
        'emphatic stress',
        'rhyme',
        'phonetics',
      ],
      keywords: ['same vowel sound', 'same consonant sound', 'rhyme', 'emphatic stress', 'primary stress', 'syllable'],
    },
    {
      canonicalTopic: 'Concord & Sentence Structure',
      aliases: [
        'concord',
        'sentence structure',
        'concord & sentence structure',
        'lexis and structure',
        'lexis & structure',
        'grammar',
        'tenses',
        'prepositions',
        'clauses',
        'punctuation',
        'syntax',
      ],
      keywords: ['fill the gap', 'complete the sentence', 'concord', 'neither', 'nor', 'preposition', 'punctuated'],
    },
    {
      canonicalTopic: 'Idioms & Figurative Usage',
      aliases: [
        'idioms',
        'idioms & figurative usage',
        'figurative usage',
        'figures of speech',
        'proverbs',
        'idiomatic expressions',
      ],
      keywords: ['idiom', 'figurative', 'metaphor', 'simile', 'irony', 'hyperbole'],
    },
  ],
  mathematics: [
    {
      canonicalTopic: 'Laws of Logarithms',
      aliases: ['logarithms', 'logarithm', 'laws of logarithms', 'indices and logarithms', 'indices', 'surds'],
      keywords: ['log', 'logarithm', 'indices', 'surd', 'rationalize'],
    },
    {
      canonicalTopic: 'Quadratic Equations',
      aliases: [
        'quadratic equations',
        'quadratics',
        'algebra',
        'algebraic equations',
        'polynomials',
        'inequalities',
        'simultaneous equations',
        'binary operations',
      ],
      keywords: ['quadratic', 'roots of the equation', 'factorize', 'inequality', 'binary operation', 'polynomial'],
    },
    {
      canonicalTopic: 'Trigonometry & Bearings',
      aliases: ['trigonometry', 'trigonometry & bearings', 'bearings', 'angles of elevation'],
      keywords: ['sin', 'cos', 'tan', 'sec', 'bearing', 'elevation', 'depression', 'triangle', 'radian'],
    },
    {
      canonicalTopic: 'Differentiation & Integration',
      aliases: [
        'differentiation',
        'integration',
        'calculus',
        'differentiation & integration',
        'derivatives',
        'rates of change',
      ],
      keywords: ['dy/dx', 'derivative', 'differentiate', 'integrate', 'integral', 'minimum point', 'maximum point', 'gradient of curve'],
    },
    {
      canonicalTopic: 'Probability & Statistics',
      aliases: [
        'probability',
        'statistics',
        'probability & statistics',
        'permutation and combination',
        'permutations',
        'combinations',
        'mean median mode',
      ],
      keywords: ['probability', 'mean', 'median', 'mode', 'variance', 'standard deviation', 'die', 'dice', 'permutation', 'combination'],
    },
    {
      canonicalTopic: 'Geometry & Mensuration',
      aliases: ['geometry', 'mensuration', 'coordinate geometry', 'circle theorems', 'polygons'],
      keywords: ['circle', 'chord', 'tangent', 'polygon', 'quadrilateral', 'volume', 'surface area', 'cylinder', 'cone', 'locus'],
    },
    {
      canonicalTopic: 'Number Bases & Percentages',
      aliases: ['number bases', 'number base', 'percentages', 'ratio and proportion', 'commercial arithmetic'],
      keywords: ['base', 'binary', 'percentage', 'profit', 'loss', 'simple interest', 'compound interest', 'ratio'],
    },
    {
      canonicalTopic: 'Sequences & Series',
      aliases: ['sequences', 'series', 'arithmetic progression', 'geometric progression', 'ap and gp'],
      keywords: ['arithmetic progression', 'geometric progression', 'nth term', 'common difference', 'common ratio', 'sequence'],
    },
    {
      canonicalTopic: 'Matrices & Vectors',
      aliases: ['matrices', 'determinants', 'vectors'],
      keywords: ['matrix', 'matrices', 'determinant', 'pmatrix', 'vmatrix', 'vector', 'dot product'],
    },
  ],
  physics: [
    {
      canonicalTopic: 'Units & Measurement',
      aliases: ['units', 'units & measurement', 'measurement', 'dimensions', 'scalars and vectors', 'physical quantities'],
      keywords: ['si unit', 'dimension', 'vernier', 'micrometer', 'derived unit', 'fundamental quantity', 'scalar'],
    },
    {
      canonicalTopic: 'Projectile Motion & Vectors',
      aliases: [
        'projectile motion',
        'projectile motion & vectors',
        'mechanics',
        'kinematics',
        'motion',
        'forces',
        'vectors',
        'work energy and power',
        'gravitation',
        'simple harmonic motion',
      ],
      keywords: ['velocity', 'acceleration', 'projectile', 'momentum', 'friction', 'newton', 'kinetic energy', 'potential energy', 'gravity'],
    },
    {
      canonicalTopic: 'Electricity & Circuits',
      aliases: [
        'electricity',
        'electricity & circuits',
        'circuits',
        'current electricity',
        'electrostatics',
        'capacitors',
        'magnetism',
        'electromagnetism',
        'alternating current',
      ],
      keywords: ['current', 'voltage', 'resistance', 'ohm', 'capacitor', 'inductor', 'transformer', 'emf', 'magnetic', 'reactance'],
    },
    {
      canonicalTopic: 'Waves, Optics & Sound',
      aliases: ['waves', 'optics', 'sound', 'waves, optics & sound', 'light', 'mirrors and lenses', 'refraction'],
      keywords: ['wavelength', 'frequency', 'wave', 'refraction', 'mirror', 'lens', 'focal length', 'echo', 'resonance', 'diffraction'],
    },
    {
      canonicalTopic: 'Nuclear & Modern Physics',
      aliases: [
        'nuclear physics',
        'modern physics',
        'nuclear & modern physics',
        'radioactivity',
        'atomic physics',
        'thermal physics',
        'heat and temperature',
      ],
      keywords: ['half-life', 'radioactive', 'isotope', 'alpha', 'beta', 'gamma', 'photoelectric', 'photon', 'expansivity', 'specific heat'],
    },
  ],
  chemistry: [
    {
      canonicalTopic: 'Periodic Table Trends',
      aliases: [
        'periodic table',
        'periodic table trends',
        'atomic structure',
        'chemical bonding',
        'electronic configuration',
      ],
      keywords: ['periodic table', 'atomic radius', 'ionization', 'electronegativity', 'valence', 'orbital', 'noble gas', 'isotope'],
    },
    {
      canonicalTopic: 'Organic Chemistry & Alkanes',
      aliases: [
        'organic chemistry',
        'organic chemistry & alkanes',
        'hydrocarbons',
        'alkanes',
        'alkenes',
        'alkynes',
        'iupac nomenclature',
        'polymers',
      ],
      keywords: ['iupac', 'alkane', 'alkene', 'alkyne', 'hydrocarbon', 'ester', 'ethanol', 'ethanoic', 'isomer', 'polymer'],
    },
    {
      canonicalTopic: 'Stoichiometry & Mole Concept',
      aliases: [
        'stoichiometry',
        'mole concept',
        'stoichiometry & mole concept',
        'gas laws',
        'molarity',
        'empirical formula',
        'chemical equations',
      ],
      keywords: ['mole', 'molar', 's.t.p', 'stp', 'avogadro', 'boyle', 'charles', 'dm³', 'dm3', 'empirical formula'],
    },
    {
      canonicalTopic: 'Electrolysis & Redox',
      aliases: ['electrolysis', 'redox', 'electrolysis & redox', 'electrochemistry', 'oxidation and reduction'],
      keywords: ['electrolysis', 'cathode', 'anode', 'faraday', 'oxidation', 'reduction', 'oxidizing', 'reducing', 'electrode'],
    },
    {
      canonicalTopic: 'Acids, Bases & Salts',
      aliases: ['acids', 'bases', 'salts', 'acids, bases & salts', 'ph', 'titration', 'oxides', 'solubility'],
      keywords: ['acid', 'base', 'salt', 'ph', 'alkali', 'neutralization', 'indicator', 'oxide', 'precipitate'],
    },
  ],
  biology: [
    {
      canonicalTopic: 'Genetics & Heredity',
      aliases: ['genetics', 'heredity', 'genetics & heredity', 'chromosomes', 'variation'],
      keywords: ['gene', 'allele', 'chromosome', 'mendel', 'genotype', 'phenotype', 'dominant', 'recessive', 'blood group'],
    },
    {
      canonicalTopic: 'Cell Structure & Division',
      aliases: ['cell', 'cells', 'cell structure', 'cell structure & division', 'mitosis', 'meiosis', 'osmosis and diffusion'],
      keywords: ['mitochondria', 'ribosome', 'nucleus', 'chloroplast', 'mitosis', 'meiosis', 'osmosis', 'diffusion', 'plasmolysis'],
    },
    {
      canonicalTopic: 'Ecology & Ecosystems',
      aliases: ['ecology', 'ecosystems', 'ecology & ecosystems', 'habitats', 'food chains'],
      keywords: ['ecosystem', 'food chain', 'trophic', 'biome', 'abiotic', 'biotic', 'symbiosis', 'commensalism', 'nitrogen cycle'],
    },
    {
      canonicalTopic: 'Human Transport & Respiration',
      aliases: [
        'human transport',
        'respiration',
        'human transport & respiration',
        'circulatory system',
        'nutrition',
        'digestion',
        'excretion',
        'nervous system',
      ],
      keywords: ['heart', 'artery', 'vein', 'blood', 'alveoli', 'respiration', 'enzyme', 'kidney', 'nephron', 'photosynthesis'],
    },
    {
      canonicalTopic: 'Evolution & Adaptation',
      aliases: ['evolution', 'adaptation', 'evolution & adaptation', 'darwin', 'classification'],
      keywords: ['darwin', 'natural selection', 'evolution', 'adaptation', 'speciation', 'fossil', 'finches', 'taxonomy'],
    },
  ],
  economics: [
    {
      canonicalTopic: 'Demand, Supply & Elasticity',
      aliases: ['demand and supply', 'elasticity', 'demand, supply & elasticity', 'price determination', 'utility'],
      keywords: ['demand', 'supply', 'elasticity', 'equilibrium', 'marginal utility', 'indifference curve', 'scarcity'],
    },
    {
      canonicalTopic: 'National Income Accounting',
      aliases: ['national income', 'national income accounting', 'gdp and gnp', 'public finance'],
      keywords: ['gdp', 'gnp', 'national income', 'taxation', 'fiscal policy', 'budget', 'multiplier'],
    },
    {
      canonicalTopic: 'Money, Banking & Inflation',
      aliases: ['money', 'banking', 'inflation', 'money, banking & inflation', 'monetary policy'],
      keywords: ['inflation', 'central bank', 'commercial bank', 'money supply', 'liquidity', 'monetary policy', 'deflation'],
    },
    {
      canonicalTopic: 'International Trade',
      aliases: ['international trade', 'balance of payments', 'exchange rate'],
      keywords: ['balance of payment', 'tariff', 'comparative advantage', 'exchange rate', 'export', 'import', 'ecowas'],
    },
    {
      canonicalTopic: 'Market Structures',
      aliases: ['market structures', 'monopoly', 'perfect competition', 'oligopoly'],
      keywords: ['monopoly', 'oligopoly', 'perfect competition', 'monopolistic', 'marginal cost', 'marginal revenue'],
    },
  ],
  government: [
    {
      canonicalTopic: 'Nigerian Federalism',
      aliases: ['federalism', 'nigerian federalism', 'local government'],
      keywords: ['federalism', 'concurrent list', 'exclusive list', 'revenue allocation', 'local government', 'state creation'],
    },
    {
      canonicalTopic: 'Constitutional Development',
      aliases: ['constitutions', 'constitutional development', 'nigerian constitutions'],
      keywords: ['clifford', 'richards', 'macpherson', 'lyttleton', 'independence constitution', 'republican constitution'],
    },
    {
      canonicalTopic: 'Arms of Government',
      aliases: ['arms of government', 'legislature', 'executive', 'judiciary', 'rule of law', 'separation of powers'],
      keywords: ['legislature', 'executive', 'judiciary', 'separation of powers', 'checks and balances', 'rule of law', 'franchise'],
    },
    {
      canonicalTopic: 'Pre-Colonial Political Systems',
      aliases: ['pre-colonial systems', 'pre-colonial political systems', 'indirect rule'],
      keywords: ['oyo empire', 'hausa', 'fulani', 'emirate', 'igbo', 'age grade', 'indirect rule', 'assimilation'],
    },
    {
      canonicalTopic: 'International Organizations',
      aliases: ['international organizations', 'foreign policy', 'african union', 'united nations'],
      keywords: ['ecowas', 'african union', 'oau', 'united nations', 'commonwealth', 'opec', 'non-aligned'],
    },
  ],
  'literature-in-english': [
    {
      canonicalTopic: 'Literary Devices & Figures',
      aliases: ['literary devices', 'figures of speech', 'literary devices & figures', 'literary terms'],
      keywords: ['metaphor', 'simile', 'oxymoron', 'alliteration', 'personification', 'synecdoche', 'irony', 'onomatopoeia'],
    },
    {
      canonicalTopic: 'African Prose Texts',
      aliases: ['african prose', 'prose', 'african prose texts', 'novels'],
      keywords: ['novel', 'protagonist', 'narrator', 'plot', 'prose', 'character'],
    },
    {
      canonicalTopic: 'Drama & Characterization',
      aliases: ['drama', 'drama & characterization', 'tragedy and comedy'],
      keywords: ['act', 'scene', 'soliloquy', 'dialogue', 'tragedy', 'comedy', 'aside', 'playwright', 'catharsis'],
    },
    {
      canonicalTopic: 'Unseen Poetry Analysis',
      aliases: ['poetry', 'unseen poetry', 'unseen poetry analysis', 'poetic devices'],
      keywords: ['stanza', 'sonnet', 'rhyme scheme', 'meter', 'enjambment', 'elegy', 'ode', 'ballad'],
    },
    {
      canonicalTopic: 'Literary Appreciation',
      aliases: ['literary appreciation', 'general literary principles'],
      keywords: ['tone', 'mood', 'theme', 'setting', 'satire', 'foreshadowing'],
    },
  ],
  commerce: [
    {
      canonicalTopic: 'Money & Banking Systems',
      aliases: ['money and banking', 'money & banking systems', 'cheques', 'central bank'],
      keywords: ['cheque', 'bank', 'credit', 'clearing house', 'overdraft', 'bill of exchange'],
    },
    {
      canonicalTopic: 'Business Units & Structure',
      aliases: ['business units', 'business units & structure', 'sole proprietorship', 'partnership', 'public corporations'],
      keywords: ['sole proprietor', 'partnership', 'limited liability', 'shareholder', 'debenture', 'cooperative'],
    },
    {
      canonicalTopic: 'Foreign Trade & Customs',
      aliases: ['foreign trade', 'foreign trade & customs', 'international trade', 'bill of lading'],
      keywords: ['bill of lading', 'entrepot', 'customs', 'fob', 'cif', 'letter of credit', 'export'],
    },
    {
      canonicalTopic: 'Insurance & Risk',
      aliases: ['insurance', 'insurance & risk', 'indemnity'],
      keywords: ['insurance', 'premium', 'indemnity', 'uberrimae fidei', 'subrogation', 'insurable interest'],
    },
    {
      canonicalTopic: 'Consumer Protection',
      aliases: ['consumer protection', 'marketing', 'warehousing'],
      keywords: ['consumer', 'son', 'nafdac', 'hire purchase', 'caveat emptor', 'warehousing', 'advertising'],
    },
  ],
  geography: [
    {
      canonicalTopic: 'Map Reading & Contours',
      aliases: ['map reading', 'map reading & contours', 'contours', 'scale'],
      keywords: ['contour', 'gradient', 'bearing', 'scale', 'cross section', 'map', 'latitude', 'longitude'],
    },
    {
      canonicalTopic: 'Weather, Climate & Vegetation',
      aliases: ['weather and climate', 'weather, climate & vegetation', 'koppen classification', 'vegetation'],
      keywords: ['rainfall', 'temperature', 'isobar', 'isohyet', 'anemometer', 'savanna', 'rainforest', 'monsoon'],
    },
    {
      canonicalTopic: 'Rocks & Landforms',
      aliases: ['rocks', 'landforms', 'rocks & landforms', 'denudation', 'rivers'],
      keywords: ['igneous', 'sedimentary', 'metamorphic', 'weathering', 'erosion', 'ox-bow', 'delta', 'fold mountain'],
    },
    {
      canonicalTopic: 'Nigerian Population & Trade',
      aliases: ['population', 'nigerian geography', 'nigerian population & trade', 'settlement'],
      keywords: ['population density', 'census', 'migration', 'conurbation', 'port harcourt', 'kano', 'nigeria'],
    },
    {
      canonicalTopic: 'GIS & Remote Sensing',
      aliases: ['gis', 'remote sensing', 'gis & remote sensing'],
      keywords: ['gis', 'geographic information system', 'satellite', 'remote sensing', 'gps', 'raster', 'vector data'],
    },
  ],
  'agricultural-science': [
    {
      canonicalTopic: 'Soil Fertility & Management',
      aliases: ['soil science', 'soil fertility', 'soil fertility & management', 'manure and fertilizer'],
      keywords: ['soil', 'loam', 'clay', 'humus', 'erosion', 'leaching', 'fertilizer', 'npk', 'mulching'],
    },
    {
      canonicalTopic: 'Crop Production & Pests',
      aliases: ['crop production', 'crop protection', 'crop production & pests', 'weeds and pests'],
      keywords: ['crop rotation', 'weevil', 'fungicide', 'herbicide', 'germination', 'propagation', 'grafting'],
    },
    {
      canonicalTopic: 'Animal Nutrition & Health',
      aliases: ['animal husbandry', 'animal nutrition', 'animal nutrition & health', 'livestock'],
      keywords: ['ruminant', 'rumen', 'broiler', 'rinderpest', 'anthrax', 'ration', 'poultry', 'gestation'],
    },
    {
      canonicalTopic: 'Agricultural Economics',
      aliases: ['agricultural economics', 'farm management', 'extension'],
      keywords: ['cooperative', 'subsidy', 'marketing board', 'depreciation', 'farm records', 'agricultural extension'],
    },
    {
      canonicalTopic: 'Farm Mechanization',
      aliases: ['farm mechanization', 'farm tools and machinery'],
      keywords: ['tractor', 'plough', 'harrow', 'incubator', 'irrigation', 'mechanization'],
    },
  ],
  'christian-religious-studies': [
    {
      canonicalTopic: 'Synoptic Gospels',
      aliases: ['synoptic gospels', 'gospels', 'ministry of jesus', 'parables', 'miracles'],
      keywords: ['matthew', 'mark', 'luke', 'parable', 'beatitudes', 'transfiguration', 'baptism', 'temptation'],
    },
    {
      canonicalTopic: 'Acts of the Apostles',
      aliases: ['acts of the apostles', 'early church', 'missionary journeys'],
      keywords: ['pentecost', 'stephen', 'saul', 'paul', 'barnabas', 'cornelius', 'peter', 'jerusalem council'],
    },
    {
      canonicalTopic: 'Old Testament Covenants',
      aliases: ['old testament', 'old testament covenants', 'patriarchs', 'kings of israel'],
      keywords: ['abraham', 'moses', 'sinai', 'exodus', 'david', 'solomon', 'joshua', 'covenant', 'elijah'],
    },
    {
      canonicalTopic: 'Epistles & Christian Living',
      aliases: ['epistles', 'epistles & christian living', 'pauline epistles'],
      keywords: ['corinthians', 'galatians', 'romans', 'philippians', 'james', 'justification by faith', 'spiritual gifts'],
    },
    {
      canonicalTopic: 'Prophetic Teachings',
      aliases: ['prophets', 'prophetic teachings', 'major and minor prophets'],
      keywords: ['amos', 'hosea', 'isaiah', 'jeremiah', 'ezekiel', 'social justice', 'true religion'],
    },
  ],
  'islamic-religious-studies': [
    {
      canonicalTopic: 'Quranic Revelation & Tafsir',
      aliases: ['quran', 'quranic revelation', 'quranic revelation & tafsir', 'tafsir'],
      keywords: ['surah', 'ayah', 'makkan', 'madinan', 'revelation', 'wahy', 'tafsir', 'al-fatihah'],
    },
    {
      canonicalTopic: 'Hadith Collections',
      aliases: ['hadith', 'hadith collections', 'sunnah'],
      keywords: ['hadith', 'bukhari', 'muslim', 'isnad', 'matn', 'sunnah', 'an-nawawi'],
    },
    {
      canonicalTopic: 'Fiqh & Ibadah',
      aliases: ['fiqh', 'ibadah', 'fiqh & ibadah', 'pillars of islam', 'shariah'],
      keywords: ['salah', 'zakah', 'sawm', 'hajj', 'shahadah', 'wudu', 'tayammum', 'nikah', 'inheritance'],
    },
    {
      canonicalTopic: 'Islamic History & Caliphs',
      aliases: ['islamic history', 'islamic history & caliphs', 'rightly guided caliphs', 'seerah'],
      keywords: ['hijrah', 'badr', 'uhud', 'abu bakr', 'umar', 'uthman', 'ali', 'makkah', 'madinah'],
    },
    {
      canonicalTopic: 'Moral Teachings in Islam',
      aliases: ['moral teachings', 'moral teachings in islam', 'akhlaq'],
      keywords: ['taqwa', 'amanah', 'charity', 'patience', 'sabr', 'brotherhood', 'justice'],
    },
  ],
  'financial-accounting': [
    {
      canonicalTopic: 'Control Accounts',
      aliases: ['control accounts', 'sales ledger control', 'purchases ledger control'],
      keywords: ['control account', 'sales ledger', 'purchases ledger', 'contra entry', 'bad debts'],
    },
    {
      canonicalTopic: 'Bank Reconciliation',
      aliases: ['bank reconciliation', 'cash book'],
      keywords: ['bank reconciliation', 'unpresented cheque', 'uncredited cheque', 'standing order', 'dishonoured cheque', 'bank statement'],
    },
    {
      canonicalTopic: 'Depreciation & Final Accounts',
      aliases: ['depreciation', 'final accounts', 'depreciation & final accounts', 'profit and loss', 'balance sheet'],
      keywords: ['depreciation', 'straight line', 'reducing balance', 'provision', 'accrual', 'prepayment', 'trading account', 'balance sheet'],
    },
    {
      canonicalTopic: 'Partnership Accounts',
      aliases: ['partnership', 'partnership accounts', 'goodwill'],
      keywords: ['partnership', 'goodwill', 'interest on capital', 'drawings', 'appropriation', 'garner'],
    },
    {
      canonicalTopic: 'Incomplete Records',
      aliases: ['incomplete records', 'single entry', 'non-profit organizations', 'manufacturing accounts'],
      keywords: ['incomplete record', 'single entry', 'statement of affairs', 'receipts and payments', 'subscriptions', 'accumulated fund'],
    },
  ],
};

export function normalizeTopicToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getDefinitionsForSubject(subject: string): CanonicalTopicDefinition[] {
  const slug = toSubjectSlug(subject);
  return CANONICAL_TOPIC_DEFINITIONS[slug] || [];
}

/**
 * Resolves any bank/ALOC/UI topic label (plus optional question stem) into the closest
 * canonical syllabus topic for that subject, or preserves non-generic labels cleanly.
 */
export function resolveCanonicalTopic(
  subject: string,
  rawTopic?: string | null,
  questionText?: string | null
): string {
  const defs = getDefinitionsForSubject(subject);
  const raw = String(rawTopic || '').trim();
  const normalizedRaw = normalizeTopicToken(raw);
  const isGeneric =
    !normalizedRaw ||
    normalizedRaw === 'core syllabus' ||
    normalizedRaw === 'utme objective' ||
    normalizedRaw === 'general' ||
    normalizedRaw === 'all topics' ||
    normalizedRaw === 'mixed topics';

  if (defs.length > 0) {
    if (!isGeneric) {
      // Exact canonical or alias match
      for (const def of defs) {
        if (normalizeTopicToken(def.canonicalTopic) === normalizedRaw) {
          return def.canonicalTopic;
        }
        if (def.aliases.some((alias) => normalizeTopicToken(alias) === normalizedRaw)) {
          return def.canonicalTopic;
        }
      }
      // Substring alias match (e.g., "Laws of Logarithms & Surds" -> "Laws of Logarithms")
      for (const def of defs) {
        if (
          def.aliases.some((alias) => {
            const normAlias = normalizeTopicToken(alias);
            return (
              normAlias.length >= 4 &&
              (normalizedRaw.includes(normAlias) || normAlias.includes(normalizedRaw))
            );
          })
        ) {
          return def.canonicalTopic;
        }
      }
    }

    // Content-based inference for generic `Core Syllabus` items or unmatched labels
    const haystack = `${normalizedRaw} ${normalizeTopicToken(questionText || '')}`.trim();
    if (haystack) {
      let bestTopic: string | null = null;
      let bestScore = 0;
      for (const def of defs) {
        let score = 0;
        for (const kw of def.keywords) {
          const normKw = normalizeTopicToken(kw);
          if (normKw && haystack.includes(normKw)) {
            score += normKw.includes(' ') ? 2 : 1;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestTopic = def.canonicalTopic;
        }
      }
      if (bestTopic && bestScore > 0) {
        return bestTopic;
      }
    }
  }

  return raw || 'Core Syllabus';
}

/**
 * Determines whether a question's topic (and optionally stem) semantically matches a target topic
 * using canonical syllabus aliases + keyword signals, strictly within the target subject.
 */
export function topicsMatch(
  subject: string,
  candidateTopic: string | null | undefined,
  targetTopic: string,
  candidateQuestionText?: string | null
): boolean {
  const targetNorm = normalizeTopicToken(targetTopic);
  if (!targetNorm) return true;

  const candNorm = normalizeTopicToken(candidateTopic || '');
  if (
    candNorm &&
    (candNorm === targetNorm || candNorm.includes(targetNorm) || targetNorm.includes(candNorm))
  ) {
    return true;
  }

  const canonicalTarget = resolveCanonicalTopic(subject, targetTopic);
  const canonicalCandidate = resolveCanonicalTopic(subject, candidateTopic, candidateQuestionText);
  if (
    normalizeTopicToken(canonicalTarget) === normalizeTopicToken(canonicalCandidate) &&
    normalizeTopicToken(canonicalTarget) !== 'core syllabus'
  ) {
    return true;
  }

  // Also check if targetTopic keyword terms appear inside the candidate question stem
  const defs = getDefinitionsForSubject(subject);
  const matchedDef = defs.find(
    (d) => normalizeTopicToken(d.canonicalTopic) === normalizeTopicToken(canonicalTarget)
  );
  if (matchedDef && candidateQuestionText) {
    const stemNorm = normalizeTopicToken(candidateQuestionText);
    return matchedDef.keywords.some((kw) => {
      const kwNorm = normalizeTopicToken(kw);
      return kwNorm.length >= 4 && stemNorm.includes(kwNorm);
    });
  }

  // Fallback token match on substantive words from targetTopic against candidate stem
  // Only run when targetTopic isn't already covered by a curated CanonicalTopicDefinition
  if (!matchedDef && candidateQuestionText) {
    const stopWords = new Set([
      'and',
      'the',
      'of',
      'in',
      'laws',
      'core',
      'syllabus',
      'basic',
      'concept',
      'concepts',
      'structure',
      'structures',
      'system',
      'systems',
      'analysis',
      'general',
      'principles',
      'reading',
      'history',
      'living',
      'management',
    ]);
    const targetWords = targetNorm
      .split(' ')
      .filter((w) => w.length >= 4 && !stopWords.has(w));
    const stemNorm = normalizeTopicToken(candidateQuestionText);
    if (targetWords.length > 0 && targetWords.some((w) => stemNorm.includes(w))) {
      return true;
    }
  }

  return false;
}

/**
 * Infers a clean canonical topic only when the question's existing topic is missing or generic.
 */
export function inferQuestionTopicFromContent(
  subject: string,
  questionText: string,
  existingTopic?: string | null
): string {
  return resolveCanonicalTopic(subject, existingTopic, questionText);
}
