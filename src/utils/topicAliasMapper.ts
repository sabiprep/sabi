import { JAMB_SUBJECTS, canonicalizeJambSubject } from '../../shared/jamb';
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
    {
      canonicalTopic: 'Vocabulary & Registers',
      aliases: ['vocabulary & registers', 'registers', 'register', 'word choice'],
      keywords: ['register', 'appropriate word', 'meaning in context', 'jargon'],
    },
    {
      canonicalTopic: 'Grammar & Mechanics',
      aliases: ['grammar & mechanics', 'parts of speech', 'modifiers', 'mechanics'],
      keywords: ['pronoun', 'adverb', 'adjective', 'conjunction', 'spelling'],
    },
    {
      canonicalTopic: 'Prose & Drama Texts',
      aliases: ['prose & drama texts', 'prose', 'drama', 'set text', 'life changer'],
      keywords: ['novel', 'character', 'chapter', 'narrator', 'act', 'scene'],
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
        'differential calculus',
        'integral calculus',
        'differentiation & integration',
        'derivatives',
        'limits',
        'rates of change',
      ],
      keywords: [
        'dy/dx',
        'd/dx',
        'derivative',
        'differentiate',
        'integrate',
        'integral',
        'calculus',
        'chain rule',
        'product rule',
        'quotient rule',
        'turning point',
        'stationary point',
        'minimum point',
        'maximum point',
        'maxima and minima',
        'gradient of curve',
        'area under curve',
        'definite integral',
      ],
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
    {
      canonicalTopic: 'Binary Operations & Sets',
      aliases: ['binary operations', 'binary operations & sets', 'sets', 'venn diagram', 'algebra further', 'further topics'],
      keywords: ['binary operation', 'identity element', 'inverse element', 'union', 'intersection', 'subset'],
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
      ],
      keywords: ['half-life', 'radioactive', 'radioactivity', 'isotope', 'alpha', 'beta', 'gamma', 'photoelectric', 'photon', 'thermionic emission', 'cathode ray', 'work function', 'electron volt'],
    },
    {
      canonicalTopic: 'Thermal Physics & Heat',
      aliases: ['thermal physics & heat', 'thermal physics', 'heat', 'heat and temperature', 'thermodynamics'],
      keywords: ['expansivity', 'specific heat', 'latent heat', 'calorimeter', 'conduction', 'convection', 'thermometer'],
    },
    {
      canonicalTopic: 'Magnetism & Electromagnetism',
      aliases: ['magnetism & electromagnetism', 'magnetic fields', 'electromagnetic induction'],
      keywords: ['magnet', 'magnetic flux', 'faraday', 'lenz', 'solenoid', 'dynamo', 'galvanometer'],
    },
  ],
  chemistry: [
    {
      canonicalTopic: 'Periodic Table Trends',
      aliases: [
        'periodic table',
        'periodic table trends',
      ],
      keywords: ['periodic table', 'atomic radius', 'ionization energy', 'electronegativity', 'electron affinity', 'noble gas', 'halogen', 'alkali metal', 'transition element'],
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
    {
      canonicalTopic: 'Atomic Structure & Bonding',
      aliases: [
        'atomic structure & bonding',
        'atomic structure',
        'chemical bonding',
        'electronic configuration',
        'electron configuration',
        'electrons',
        'hybridization',
        'intermolecular forces',
      ],
      keywords: [
        'electron',
        'electrons',
        'electronic configuration',
        'electron configuration',
        'proton',
        'neutron',
        'orbital',
        'orbitals',
        'subshell',
        'valence',
        'shell',
        'isotope',
        'ionic bond',
        'covalent bond',
        'metallic bond',
        'hydrogen bond',
        'quantum number',
        'aufbau',
        'hund',
        'pauli',
        'bohr',
      ],
    },
    {
      canonicalTopic: 'States of Matter & Gas Laws',
      aliases: ['states of matter', 'states of matter & gas laws', 'kinetic theory'],
      keywords: ['ideal gas', 'graham', 'dalton', 'vapour pressure', 'diffusion of gases', 'sublimation'],
    },
    {
      canonicalTopic: 'Energetics & Chemical Equilibrium',
      aliases: ['energetics', 'energetics & chemical equilibrium', 'thermochemistry', 'rates of reaction'],
      keywords: ['enthalpy', 'entropy', 'le chatelier', 'catalyst', 'activation energy', 'exothermic', 'endothermic'],
    },
    {
      canonicalTopic: 'Separation Techniques & Industry',
      aliases: ['separation and purification', 'separation techniques & industry', 'chemistry and industry', 'inorganic chemistry'],
      keywords: ['distillation', 'chromatography', 'filtration', 'crystallization', 'haber process', 'contact process'],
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
    {
      canonicalTopic: 'Variety of Organisms',
      aliases: ['variety of organisms', 'classification of living things', 'monera protista fungi'],
      keywords: ['phylum', 'arthropoda', 'chordata', 'bryophyte', 'pteridophyte', 'binomial'],
    },
    {
      canonicalTopic: 'Plant Biology & Nutrition',
      aliases: ['plant biology', 'plant biology & nutrition', 'transpiration', 'tropism'],
      keywords: ['xylem', 'phloem', 'stomata', 'transpiration', 'auxin', 'phototropism'],
    },
    {
      canonicalTopic: 'Microbiology & Health',
      aliases: ['microbiology', 'microbiology & health', 'microorganisms', 'diseases and immunity'],
      keywords: ['bacteria', 'virus', 'malaria', 'plasmodium', 'antibiotic', 'immunization', 'vector'],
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
    {
      canonicalTopic: 'Microeconomics & Production',
      aliases: ['microeconomics', 'microeconomics & production', 'economics as a science', 'theory of production', 'theory of cost'],
      keywords: ['opportunity cost', 'production possibility', 'diminishing returns', 'division of labour', 'total product'],
    },
    {
      canonicalTopic: 'Macroeconomics & Fiscal Policy',
      aliases: ['macroeconomics', 'macroeconomics & fiscal policy', 'unemployment', 'business cycle'],
      keywords: ['unemployment', 'recession', 'aggregate demand', 'government expenditure', 'deficit financing'],
    },
    {
      canonicalTopic: 'Development & Financial Economics',
      aliases: ['development economics', 'financial economics', 'development & financial economics', 'economic growth'],
      keywords: ['economic development', 'industrialization', 'stock exchange', 'capital market', 'population growth'],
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
      aliases: ['international organizations', 'international relations', 'foreign policy', 'african union', 'united nations'],
      keywords: ['ecowas', 'african union', 'oau', 'united nations', 'commonwealth', 'opec', 'non-aligned'],
    },
    {
      canonicalTopic: 'Political Concepts & Ideologies',
      aliases: ['political concepts', 'political thought', 'political concepts & ideologies', 'sovereignty', 'democracy'],
      keywords: ['sovereignty', 'fascism', 'socialism', 'capitalism', 'communalism', 'feudalism', 'political culture'],
    },
    {
      canonicalTopic: 'Public Service & Electoral Systems',
      aliases: ['public service', 'public service & electoral systems', 'civil service', 'elections'],
      keywords: ['civil service', 'ombudsman', 'electoral commission', 'inec', 'proportional representation', 'public corporation'],
    },
    {
      canonicalTopic: 'African Politics & Foreign Policy',
      aliases: ['african politics', 'african politics & foreign policy', 'nigerian foreign policy', 'military rule'],
      keywords: ['military intervention', 'nationalism', 'decolonization', 'pan-africanism', 'nepad'],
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
    {
      canonicalTopic: 'Non-African Prose & Drama',
      aliases: ['non-african prose', 'non-african drama', 'non-african prose & drama'],
      keywords: ['shakespeare', 'elizabethan', 'gothic', 'victorian'],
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
    {
      canonicalTopic: 'Warehousing, Transport & Marketing',
      aliases: ['warehousing, transport & marketing', 'transport', 'communication', 'channels of distribution'],
      keywords: ['pipeline', 'containerization', 'bonded warehouse', 'wholesaler', 'retailer', 'marketing mix'],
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
    {
      canonicalTopic: 'Regional & Economic Geography',
      aliases: ['regional & economic geography', 'ecowas geography', 'industrialization'],
      keywords: ['hydroelectric', 'kainji', 'railway', 'agriculture', 'mining', 'tin', 'coal'],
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
    {
      canonicalTopic: 'Forestry, Genetics & Extension',
      aliases: ['forestry, genetics & extension', 'agroforestry', 'crop improvement'],
      keywords: ['taungya', 'afforestation', 'selective breeding', 'hybridization', 'extension agent'],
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
  accounting: [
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
    {
      canonicalTopic: 'Double Entry & Ledger Principles',
      aliases: ['double entry principles', 'accounting fundamentals', 'double entry & ledger principles', 'trial balance'],
      keywords: ['debit', 'credit', 'trial balance', 'suspense account', 'journal', 'error of commission'],
    },
    {
      canonicalTopic: 'Cash Book & Bank Transactions',
      aliases: ['cash book', 'bank transactions', 'cash book & bank transactions', 'petty cash'],
      keywords: ['three-column', 'imprest', 'petty cash', 'discount allowed', 'discount received'],
    },
    {
      canonicalTopic: 'Departmental, Branch & Cost Accounts',
      aliases: ['branch accounts', 'departmental accounts', 'cost accounting', 'departmental, branch & cost accounts'],
      keywords: ['branch', 'departmental', 'overhead', 'prime cost', 'work in progress'],
    },
    {
      canonicalTopic: 'Not-for-Profit & Sole Trader Accounts',
      aliases: ['not for profit', 'sole trader accounts', 'not-for-profit & sole trader accounts'],
      keywords: ['income and expenditure', 'club', 'accumulated fund', 'sole trader'],
    },
  ],
  history: [
    {
      canonicalTopic: 'Pre-Colonial Nigerian History',
      aliases: ['pre-colonial nigeria', 'pre-colonial nigerian history', 'oyo empire', 'kanem bornu', 'benin kingdom'],
      keywords: ['oyo mesi', 'kanem', 'bornu', 'igbo-ukwu', 'nok', 'hausa states', 'benin'],
    },
    {
      canonicalTopic: 'Colonial Administration in Nigeria',
      aliases: ['colonial administration', 'colonial rule', 'amalgamation', 'indirect rule'],
      keywords: ['lugard', '1914 amalgamation', 'indirect rule', 'royal niger company', 'warrant chiefs'],
    },
    {
      canonicalTopic: 'Nationalism & Independence',
      aliases: ['nationalism', 'nationalism & independence', 'constitutional conferences'],
      keywords: ['herbert macaulay', 'azikiwe', 'awolowo', 'ahmadu bello', 'nnc', 'action group', 'independence'],
    },
    {
      canonicalTopic: 'Post-Independence Nigeria',
      aliases: ['post-independence nigeria', 'civil war', 'military regimes', 'first republic'],
      keywords: ['first republic', 'civil war', 'biafra', 'yakubu gowon', 'state creation'],
    },
    {
      canonicalTopic: 'West African & African History',
      aliases: ['west african history', 'african history', 'songhai', 'mali empire'],
      keywords: ['mali', 'songhai', 'ghana empire', 'asante', 'mansa musa', 'askia'],
    },
    {
      canonicalTopic: 'ECOWAS, AU & Global Relations',
      aliases: ['ecowas, au & global relations', 'oau', 'ecowas', 'african diaspora'],
      keywords: ['ecowas', 'ecomog', 'oau', 'african union', 'pan-africanism'],
    },
  ],
  yoruba: [
    {
      canonicalTopic: 'Yoruba Phonology & Orthography',
      aliases: ['yoruba phonology', 'fónọ́lọ́jì', 'orthography', 'vowels and tones'],
      keywords: ['fáwẹ̀lì', 'kọ́ńsónáǹtì', 'àránmúpè', 'ohùn', 'tone mark', 'ami ohun'],
    },
    {
      canonicalTopic: 'Yoruba Grammar & Syntax',
      aliases: ['yoruba grammar', 'gírámà', 'morphology', 'sentence structure'],
      keywords: ['ọ̀rọ̀ orúkọ', 'ọ̀rọ̀ ìṣe', 'àpólà', 'gbólóhùn', 'syntax'],
    },
    {
      canonicalTopic: 'Oral Literature (Ewì & Àlọ́)',
      aliases: ['oral literature', 'ewì', 'àlọ́', 'oríkì', 'òwe'],
      keywords: ['oríkì', 'ewì', 'àlọ́', 'òwe', 'ijálá', 'rárà'],
    },
    {
      canonicalTopic: 'Written Prose & Drama',
      aliases: ['written prose', 'yoruba drama', 'ìtàn àròsọ', 'eré oníṣe'],
      keywords: ['ìtàn àròsọ', 'eré oníṣe', 'fagunwa', 'ògúndè', 'prose'],
    },
    {
      canonicalTopic: 'Yoruba Culture & Traditions',
      aliases: ['yoruba culture', 'àṣà', 'traditional festivals', 'marriage and naming'],
      keywords: ['àṣà', 'ìgbéyàwó', 'ìsọmọlórúkọ', 'oyè jíjẹ', 'ọ̀rúnmìlà'],
    },
    {
      canonicalTopic: 'Translation & Comprehension',
      aliases: ['translation', 'àkàyé', 'ògbufọ̀'],
      keywords: ['àkàyé', 'ògbufọ̀', 'translation', 'comprehension'],
    },
  ],
  igbo: [
    {
      canonicalTopic: 'Igbo Phonology & Orthography',
      aliases: ['igbo phonology', 'ụdaasụsụ', 'onwu orthography', 'vowel harmony'],
      keywords: ['ụdaume', 'mgbochiume', 'ndakọrịta ụdaume', 'ọnwụ', 'ụdaolu'],
    },
    {
      canonicalTopic: 'Igbo Grammar & Morphology',
      aliases: ['igbo grammar', 'ụtọasụsụ', 'syntax'],
      keywords: ['mkpọaha', 'ngwaa', 'nkejiasụsụ', 'ahịrịokwu', 'mgbakwụnye'],
    },
    {
      canonicalTopic: 'Oral Literature (Ilu & Akụkọ Ifo)',
      aliases: ['igbo oral literature', 'ilu', 'akụkọ ifo', 'agụmagụ ọnụ'],
      keywords: ['ilu', 'akụkọ ifo', 'abụ ọnụ', 'egwu', 'atụmatụ okwu'],
    },
    {
      canonicalTopic: 'Written Prose & Drama',
      aliases: ['igbo prose', 'igbo drama', 'agụmagụ ederede'],
      keywords: ['iduuazị', 'ejije', 'abụ', 'agụmagụ', 'omenuko'],
    },
    {
      canonicalTopic: 'Omenala (Igbo Culture & Institutions)',
      aliases: ['omenala', 'igbo culture', 'oji', 'chi'],
      keywords: ['omenala', 'ọjị', 'ichie', 'ọzọ', 'iriji', 'ekpe'],
    },
    {
      canonicalTopic: 'Translation & Comprehension',
      aliases: ['igbo translation', 'nghọta', 'ntụgharị'],
      keywords: ['nghọta', 'ntụgharị', 'comprehension', 'translation'],
    },
  ],
  hausa: [
    {
      canonicalTopic: 'Hausa Phonology & Orthography',
      aliases: ['hausa phonology', 'furucin hausa', 'tsarin rubutu'],
      keywords: ['wasali', 'baƙi', 'karin sauti', 'ƙ', 'ɓ', 'ɗ'],
    },
    {
      canonicalTopic: 'Hausa Grammar & Syntax',
      aliases: ['hausa grammar', 'nahawun hausa', 'parts of speech'],
      keywords: ['suna', 'aikatau', 'siffa', 'wakilin suna', 'jimla'],
    },
    {
      canonicalTopic: 'Oral Literature (Wakoki & Tatsuniya)',
      aliases: ['hausa oral literature', 'tatsuniya', 'waƙa', 'karin magana'],
      keywords: ['tatsuniya', 'waƙa', 'karin magana', 'almara', 'kirari'],
    },
    {
      canonicalTopic: 'Written Prose & Drama',
      aliases: ['hausa prose', 'hausa drama', 'zube', 'wasan kwaikwayo'],
      keywords: ['zube', 'wasan kwaikwayo', 'rubutacciyar waƙa', 'magana jari ce'],
    },
    {
      canonicalTopic: "Al'adun Hausawa (Culture & History)",
      aliases: ['hausa culture', "al'adun hausawa", 'sarauta'],
      keywords: ['sarauta', 'aure', 'sana’a', 'biki', 'al’ada'],
    },
    {
      canonicalTopic: 'Translation & Comprehension',
      aliases: ['hausa translation', 'fassara', 'auna fahimta'],
      keywords: ['fassara', 'auna fahimta', 'comprehension', 'translation'],
    },
  ],
  music: [
    {
      canonicalTopic: 'Rudiments & Music Notation',
      aliases: ['rudiments', 'music notation', 'time signatures', 'clefs'],
      keywords: ['clef', 'treble', 'bass', 'minim', 'crotchet', 'quaver', 'semibreve', 'time signature'],
    },
    {
      canonicalTopic: 'Scales, Intervals & Chords',
      aliases: ['scales', 'intervals', 'chords', 'triads', 'key signatures'],
      keywords: ['major scale', 'minor scale', 'pentatonic', 'interval', 'triad', 'inversion', 'key signature'],
    },
    {
      canonicalTopic: 'Harmony & Counterpoint',
      aliases: ['harmony', 'cadences', 'four-part harmony', 'modulation'],
      keywords: ['cadence', 'plagal', 'perfect cadence', 'imperfect', 'modulation', 'satb'],
    },
    {
      canonicalTopic: 'African Traditional Music',
      aliases: ['african music', 'nigerian traditional music', 'folk songs'],
      keywords: ['talking drum', 'dundun', 'ogen', 'udu', 'call and response', 'polyphony', 'mbira'],
    },
    {
      canonicalTopic: 'Western Music History',
      aliases: ['western music', 'baroque classical romantic'],
      keywords: ['baroque', 'classical', 'romantic', 'bach', 'mozart', 'beethoven', 'symphony', 'sonata'],
    },
    {
      canonicalTopic: 'Musical Instruments & Acoustics',
      aliases: ['musical instruments', 'acoustics', 'hornboestel sachs'],
      keywords: ['idiophone', 'membranophone', 'chordophone', 'aerophone', 'pitch', 'timbre'],
    },
  ],
  'fine-art': [
    {
      canonicalTopic: 'Elements & Principles of Design',
      aliases: ['elements of design', 'principles of design', 'balance and rhythm'],
      keywords: ['line', 'shape', 'form', 'texture', 'balance', 'proportion', 'contrast', 'rhythm'],
    },
    {
      canonicalTopic: 'Drawing, Painting & Colour Theory',
      aliases: ['colour theory', 'painting', 'perspective', 'shading'],
      keywords: ['primary colour', 'secondary colour', 'complementary', 'chiaroscuro', 'perspective', 'hue', 'tint'],
    },
    {
      canonicalTopic: 'Nigerian Traditional & Contemporary Art',
      aliases: ['nigerian art', 'nok ife benin', 'contemporary artists'],
      keywords: ['nok terracotta', 'ife bronze', 'igbo-ukwu', 'benin ivory', 'onabolu', 'enwonwu', 'oshogbo'],
    },
    {
      canonicalTopic: 'Graphics, Textiles & Ceramics',
      aliases: ['graphics', 'textiles', 'ceramics', 'printmaking'],
      keywords: ['batik', 'adire', 'kiln', 'glaze', 'typography', 'poster', 'screen printing'],
    },
    {
      canonicalTopic: 'Sculpture & Art Appreciation',
      aliases: ['sculpture', 'art appreciation', 'modelling and carving'],
      keywords: ['armature', 'relief', 'terracotta', 'papier mache', 'carving', 'casting'],
    },
  ],
  french: [
    {
      canonicalTopic: 'French Comprehension & Vocabulary',
      aliases: ['french comprehension', 'vocabulaire', 'lexique'],
      keywords: ['texte', 'passage', 'synonyme', 'antonyme', 'signifie'],
    },
    {
      canonicalTopic: 'French Grammar, Tenses & Agreement',
      aliases: ['french grammar', 'grammaire', 'conjugaison', 'temps verbaux'],
      keywords: ['passé composé', 'imparfait', 'futur', 'accord', 'pronom', 'article', 'adjectif'],
    },
    {
      canonicalTopic: 'French Phonetics & Pronunciation',
      aliases: ['french phonetics', 'phonétique', 'liaison'],
      keywords: ['son', 'voyelle nasale', 'liaison', 'accent aigu', 'cédille'],
    },
    {
      canonicalTopic: 'Translation (French–English)',
      aliases: ['french translation', 'traduction'],
      keywords: ['traduisez', 'translation', 'translate', 'en français', 'in english'],
    },
    {
      canonicalTopic: 'Everyday Communication & Francophone Culture',
      aliases: ['francophone culture', 'expression écrite', 'situation'],
      keywords: ['salutation', 'francophonie', 'expression', 'politesse', 'dialogue'],
    },
  ],
  arabic: [
    {
      canonicalTopic: 'Arabic Comprehension & Vocabulary',
      aliases: ['arabic comprehension', 'al-fahm', 'vocabulary'],
      keywords: ['meaning', 'synonym', 'passage', 'vocabulary'],
    },
    {
      canonicalTopic: 'Arabic Grammar (Nahw & Sarf)',
      aliases: ['nahw', 'sarf', 'arabic grammar', 'syntax and morphology'],
      keywords: ['fail', 'mafool', 'mubtada', 'khabar', 'marfu', 'mansub', 'majrur', 'nahw', 'sarf'],
    },
    {
      canonicalTopic: 'Arabic Literature & Poetry',
      aliases: ['arabic literature', 'jahiliyyah', 'arabic poetry'],
      keywords: ['qasidah', 'jahili', 'umayyad', 'abbasid', 'al-mutanabbi', 'balaghah'],
    },
    {
      canonicalTopic: 'Translation (Arabic–English)',
      aliases: ['arabic translation', 'tarjamah'],
      keywords: ['translate', 'translation', 'tarjamah'],
    },
    {
      canonicalTopic: 'Islamic & Arabic Cultural Texts',
      aliases: ['arabic culture', 'cultural texts', 'west african arabic'],
      keywords: ['timbuktu', 'sokoto', 'uthman dan fodio', 'manuscript', 'arab world'],
    },
  ],
  'home-economics': [
    {
      canonicalTopic: 'Food, Nutrition & Meal Planning',
      aliases: ['food and nutrition', 'meal planning', 'nutrients', 'cooking methods'],
      keywords: ['vitamin', 'protein', 'carbohydrate', 'scurvy', 'kwashiorkor', 'blanching', 'balanced diet'],
    },
    {
      canonicalTopic: 'Clothing, Textiles & Garment Care',
      aliases: ['clothing and textiles', 'fabrics', 'sewing', 'laundry'],
      keywords: ['warp', 'weft', 'cotton', 'linen', 'seam', 'dart', 'laundry', 'stain removal'],
    },
    {
      canonicalTopic: 'Family Living & Child Development',
      aliases: ['family living', 'child development', 'immunization', 'marriage'],
      keywords: ['weaning', 'antenatal', 'immunization', 'nuclear family', 'extended family', 'adolescence'],
    },
    {
      canonicalTopic: 'Home Management & Consumer Education',
      aliases: ['home management', 'consumer education', 'budgeting'],
      keywords: ['budget', 'hire purchase', 'impulse buying', 'consumer rights', 'work simplification'],
    },
    {
      canonicalTopic: 'Housing, Interior & Sanitation',
      aliases: ['housing', 'interior decoration', 'sanitation', 'refuse disposal'],
      keywords: ['ventilation', 'lighting', 'colour scheme', 'sanitation', 'drainage', 'ergonomics'],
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

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(normalizedHaystack: string, normalizedTerm: string): boolean {
  if (!normalizedHaystack || !normalizedTerm) return false;
  const regex = new RegExp(`(?:^|\\s)${escapeRegExp(normalizedTerm)}(?:$|\\s)`, 'i');
  return regex.test(normalizedHaystack);
}

function extractFocusHintFromText(text: string): string {
  const cleaned = String(text || '')
    .replace(
      /\b(?:can\s+you|could\s+you|please|kindly|give\s+me|send\s+me|create|generate|prepare|make|build|set\s*up|setup|ask\s+me|test\s+me|quiz\s+me|practice|drill|smart\s+practice|directory|questions?|examples?|some|more|about|regarding|for|on|this|that|it|a|an|the|15|20|30)\b/gi,
      ' '
    )
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3) return '';
  return cleaned.split(' ').slice(0, 4).join(' ');
}

/**
 * Infers the exact JAMB subject and canonical topic from the active prompt and recent
 * chat messages so SABI AI never defaults to English Language when the student is asking
 * about electrons, Stoichiometry, Quadratic Equations, Demand & Supply, etc.
 */
export function inferSubjectAndTopicFromConversation(params: {
  selectedSubject?: string;
  activeTopic?: string;
  prompt: string;
  recentMessages?: Array<{
    role?: string;
    sender?: string;
    text?: string;
    content?: string;
    subject?: string;
    topic?: string;
    isAutomatedCoachBriefing?: boolean;
  }>;
  chosenSubjects?: string[];
  fallbackSubject?: string;
}): {
  subjectCanonical: string;
  topicLabel: string;
  focusHint: string;
  wasInferred: boolean;
} {
  const selected = String(params.selectedSubject || '').trim();
  const hasExplicitSubject = Boolean(selected && selected !== 'All Subjects');
  const activeTopic = String(params.activeTopic || '').trim();
  const promptText = String(params.prompt || '').trim();

  const nonCoachMessages = (params.recentMessages || []).filter(
    (m) => m && !m.isAutomatedCoachBriefing
  );
  const recentWindow = nonCoachMessages.slice(-6);
  const recentUserOrAssistantText = recentWindow
    .map((m) => String(m.text || m.content || '').trim())
    .filter(Boolean)
    .join(' \n ');

  const normPrompt = normalizeTopicToken(promptText);
  const normRecent = normalizeTopicToken(recentUserOrAssistantText);
  const chosenSet = new Set(
    (params.chosenSubjects || []).map((s) => canonicalizeJambSubject(s).toLowerCase())
  );

  let resolvedSubject = hasExplicitSubject ? canonicalizeJambSubject(selected) : '';
  let wasInferred = false;

  if (!resolvedSubject) {
    let bestSubject = '';
    let bestScore = 0;

    for (const meta of JAMB_SUBJECTS) {
      const canonical = meta.name;
      const slug = toSubjectSlug(canonical);
      const defs = CANONICAL_TOPIC_DEFINITIONS[slug] || [];
      let score = 0;

      const isEnglish = canonical === 'English Language';
      const subjectTerms = [canonical, ...(meta.aliases || [])]
        .map((t) => normalizeTopicToken(t))
        .filter((t) => t.length >= 3);

      for (const term of subjectTerms) {
        if (containsWholeTerm(normPrompt, term)) score += 12;
        else if (containsWholeTerm(normRecent, term)) score += 5;
      }

      if (isEnglish) {
        const explicitEnglishPrompt =
          (/\b(?:english\s+(?:language|questions?|practice|drill|quiz|test|past\s+questions?|jamb|topics?)|(?:questions?|practice|drill|quiz|test|topic|topics|study|revise|learn)\s+(?:on|for|about)?\s*english|use\s+of\s+english|oral\s+english)\b/i.test(
            promptText
          ) ||
            /^\s*english\s*$/i.test(promptText)) &&
          !/\b(?:in|using|to)\s+(?:plain|simple|clear|easy|normal|standard)?\s*english\b/i.test(
            promptText
          );
        if (explicitEnglishPrompt) {
          score += 12;
        }
        // Explicit English-subject markers only when phrasing truly pertains to JAMB Use of English
        if (/\b(?:antonyms?|synonyms?|emphatic\s+stress|oral\s+stress|concord|lexis\s+and\s+structure)\b/i.test(promptText)) {
          score += 8;
        }
      }

      for (const def of defs) {
        const canonNorm = normalizeTopicToken(def.canonicalTopic);
        if (canonNorm && containsWholeTerm(normPrompt, canonNorm)) score += 8;
        else if (canonNorm && containsWholeTerm(normRecent, canonNorm)) score += 4;

        for (const alias of def.aliases) {
          const aliasNorm = normalizeTopicToken(alias);
          if (!aliasNorm) continue;
          if (containsWholeTerm(normPrompt, aliasNorm)) {
            score += aliasNorm.includes(' ') ? 7 : 5;
          } else if (containsWholeTerm(normRecent, aliasNorm)) {
            score += aliasNorm.includes(' ') ? 3.5 : 2.5;
          }
        }

        for (const kw of def.keywords) {
          const kwNorm = normalizeTopicToken(kw);
          if (!kwNorm || kwNorm.length < 3) continue;
          if (containsWholeTerm(normPrompt, kwNorm)) {
            score += kwNorm.includes(' ') ? 4 : 2.5;
          } else if (containsWholeTerm(normRecent, kwNorm)) {
            score += kwNorm.includes(' ') ? 2 : 1.25;
          }
        }
      }

      if (score > 0 && chosenSet.has(canonical.toLowerCase())) {
        score += 0.5;
      }

      if (score > bestScore) {
        bestScore = score;
        bestSubject = canonical;
      }
    }

    if (bestSubject && bestScore >= 1.25) {
      resolvedSubject = bestSubject;
      wasInferred = true;
    }
  }

  if (!resolvedSubject) {
    // Check explicit subject saved on most recent non-coach message in this thread
    const lastTaggedMsg = [...nonCoachMessages]
      .reverse()
      .find((m) => m.subject && m.subject !== 'All Subjects');
    if (lastTaggedMsg?.subject) {
      resolvedSubject = canonicalizeJambSubject(lastTaggedMsg.subject);
      wasInferred = true;
    }
  }

  if (!resolvedSubject) {
    resolvedSubject = canonicalizeJambSubject(
      params.fallbackSubject ||
        params.chosenSubjects?.find((s) => s !== 'English Language') ||
        params.chosenSubjects?.[0] ||
        'Chemistry'
    );
  }

  // Resolve the tightest canonical topic inside resolvedSubject
  const promptTopic = normPrompt
    ? resolveCanonicalTopic(resolvedSubject, undefined, promptText)
    : 'Core Syllabus';
  const recentTopic =
    promptTopic === 'Core Syllabus' && normRecent
      ? resolveCanonicalTopic(resolvedSubject, undefined, recentUserOrAssistantText)
      : 'Core Syllabus';
  const msgTopic = [...nonCoachMessages]
    .reverse()
    .find((m) => m.topic && normalizeTopicToken(m.topic) !== 'core syllabus')?.topic;

  let resolvedTopic = 'Core Syllabus';
  if (promptTopic && promptTopic !== 'Core Syllabus') {
    resolvedTopic = promptTopic;
  } else if (recentTopic && recentTopic !== 'Core Syllabus') {
    resolvedTopic = recentTopic;
  } else if (activeTopic && normalizeTopicToken(activeTopic) !== 'core syllabus') {
    resolvedTopic = resolveCanonicalTopic(resolvedSubject, activeTopic);
  } else if (msgTopic) {
    resolvedTopic = resolveCanonicalTopic(resolvedSubject, msgTopic);
  }

  const promptHint = extractFocusHintFromText(promptText);
  const recentUserHint = extractFocusHintFromText(
    [...nonCoachMessages]
      .reverse()
      .find((m) => m.role === 'user' && extractFocusHintFromText(String(m.text || m.content || '')))
      ?.text || ''
  );
  const focusHint = promptHint || recentUserHint || resolvedTopic;

  return {
    subjectCanonical: resolvedSubject,
    topicLabel: resolvedTopic,
    focusHint,
    wasInferred,
  };
}
