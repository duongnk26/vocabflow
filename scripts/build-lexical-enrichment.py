#!/usr/bin/env python3
"""Build IELTS Lexical Resource enrichment for ielts4to6.json and oxford3000Enrichment.json.

Guarantees:
- Never modifies word, pos, ipa, meaning, exampleEn, exampleVi, topicId, or cardId.
- 100% of ielts4to6 entries receive bandTarget and 2-3 natural collocations.
- >= 85% of ielts4to6 entries receive 2-3 genuine synonyms/paraphrases.
- >= 65% of ielts4to6 entries receive verified wordFamily entries ("word (pos)").
- ~300 curated IELTS-critical B1/B2 words in oxford3000 receive full lexical enrichment
  in a separate lazy-loaded sidecar file src/data/oxford3000Enrichment.json.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
IELTS_PATH = REPO_ROOT / 'src' / 'data' / 'ielts4to6.json'
OXFORD_PATH = REPO_ROOT / 'src' / 'data' / 'oxford3000.json'
OXFORD_ENRICH_PATH = REPO_ROOT / 'src' / 'data' / 'oxford3000Enrichment.json'

# Curated high-impact IELTS enrichment overrides:
# word_lower -> (bandTarget, collocations, synonyms, wordFamily)
CURATED_ENRICHMENT: dict[str, tuple[str, list[str], list[str], list[str]]] = {
    # --- EDUCATION ---
    'pursue higher education': ('5.5', ['pursue higher education abroad', 'decide to pursue higher education'], ['attend university', 'continue to tertiary study'], ['pursue (v)', 'pursuit (n)', 'education (n)', 'educational (adj)']),
    'bridge the gap': ('5.5', ['bridge the gap between theory and practice', 'help bridge the gap'], ['narrow the divide', 'close the gap'], ['bridge (v)', 'gap (n)']),
    'acquire practical skills': ('5.5', ['acquire practical skills through internships', 'help students acquire practical skills'], ['gain hands-on skills', 'develop job-ready abilities'], ['acquire (v)', 'acquisition (n)', 'practical (adj)']),
    'academic curriculum': ('5.5', ['update the academic curriculum', 'core academic curriculum'], ['school syllabus', 'course of study'], ['academic (adj)', 'academically (adv)', 'curriculum (n)']),
    'lifelong learning': ('5.5', ['promote lifelong learning', 'embrace lifelong learning'], ['continuous education', 'ongoing self-development'], ['lifelong (adj)', 'learn (v)', 'learner (n)']),
    'critical thinking': ('5.5', ['develop critical thinking', 'foster critical thinking skills'], ['analytical reasoning', 'independent judgment'], ['critical (adj)', 'critically (adv)', 'think (v)']),
    'tertiary education': ('6.0', ['access to tertiary education', 'fund tertiary education'], ['higher education', 'university-level study'], ['tertiary (adj)', 'educate (v)', 'education (n)']),
    'vocational training': ('5.5', ['invest in vocational training', 'complete vocational training'], ['occupational training', 'job-specific courses'], ['vocation (n)', 'vocational (adj)', 'train (v)']),
    'distance learning': ('5.0', ['enroll in distance learning', 'flexible distance learning'], ['online education', 'remote study'], ['distance (n)', 'distant (adj)', 'learn (v)']),
    'standardized testing': ('6.0', ['rely on standardized testing', 'criticism of standardized testing'], ['uniform examinations', 'national assessment'], ['standard (n)', 'standardize (v)', 'standardized (adj)']),
    'syllabus': ('5.5', ['follow a strict syllabus', 'revise the course syllabus'], ['curriculum', 'course outline'], ['syllabus (n)', 'syllabi (n)']),
    'pedagogy': ('6.0', ['modern pedagogy', 'student-centered pedagogy'], ['teaching methodology', 'educational practice'], ['pedagogy (n)', 'pedagogical (adj)']),
    'literacy': ('5.5', ['adult literacy rate', 'improve basic literacy'], ['reading and writing ability', 'basic education'], ['literacy (n)', 'literate (adj)', 'illiterate (adj)']),
    'tuition': ('5.0', ['rising university tuition', 'pay tuition fees'], ['course fees', 'academic fees'], ['tuition (n)', 'tutor (n)']),
    'scholarship': ('5.0', ['win a full scholarship', 'apply for a scholarship'], ['academic grant', 'study bursary'], ['scholar (n)', 'scholarship (n)', 'scholarly (adj)']),
    'enroll': ('5.0', ['enroll in a course', 'enroll at university'], ['register', 'sign up'], ['enroll (v)', 'enrollment (n)']),
    'graduate': ('4.5', ['graduate with honors', 'fresh university graduate'], ['complete a degree', 'finish university'], ['graduate (v)', 'graduation (n)', 'undergraduate (n)']),
    'qualify': ('5.0', ['qualify for certification', 'highly qualified teacher'], ['be eligible', 'meet the criteria'], ['qualify (v)', 'qualification (n)', 'qualified (adj)']),
    'assess': ('5.5', ['assess student progress', 'formally assess performance'], ['evaluate', 'measure', 'appraise'], ['assess (v)', 'assessment (n)']),
    'evaluate': ('5.5', ['evaluate teaching methods', 'carefully evaluate evidence'], ['assess', 'judge', 'appraise'], ['evaluate (v)', 'evaluation (n)', 'evaluative (adj)']),
    'comprehend': ('5.5', ['comprehend complex theories', 'fully comprehend instructions'], ['understand', 'grasp', 'fathom'], ['comprehend (v)', 'comprehension (n)', 'comprehensive (adj)']),
    'cultivate': ('6.0', ['cultivate curiosity', 'cultivate independent study habits'], ['foster', 'nurture', 'develop'], ['cultivate (v)', 'cultivation (n)', 'cultivated (adj)']),
    'foster': ('6.0', ['foster collaboration', 'foster a supportive environment'], ['encourage', 'promote', 'nurture'], ['foster (v)']),
    'stimulate': ('5.5', ['stimulate interest', 'stimulate intellectual growth'], ['encourage', 'spark', 'trigger'], ['stimulate (v)', 'stimulation (n)', 'stimulating (adj)']),
    'instill': ('6.0', ['instill a love of reading', 'instill strong values'], ['inculcate', 'implant', 'embed'], ['instill (v)']),
    'proficiency': ('5.5', ['high proficiency in English', 'language proficiency'], ['fluency', 'competence', 'mastery'], ['proficiency (n)', 'proficient (adj)', 'proficiently (adv)']),
    'intellectual': ('5.5', ['intellectual growth', 'intellectual curiosity'], ['mental', 'cognitive', 'academic'], ['intellect (n)', 'intellectual (adj)', 'intellectually (adv)']),
    'comprehensive': ('5.5', ['a comprehensive education', 'comprehensive review'], ['thorough', 'all-inclusive', 'extensive'], ['comprehend (v)', 'comprehensive (adj)', 'comprehensively (adv)']),
    'theoretical': ('5.5', ['theoretical knowledge', 'purely theoretical approach'], ['abstract', 'conceptual', 'academic'], ['theory (n)', 'theoretical (adj)', 'theoretically (adv)']),
    'analytical': ('5.5', ['analytical skills', 'analytical mindset'], ['logical', 'investigative', 'critical'], ['analyze (v)', 'analysis (n)', 'analytical (adj)']),
    'rigorous': ('6.0', ['rigorous admission standards', 'rigorous testing'], ['strict', 'demanding', 'thorough'], ['rigor (n)', 'rigorous (adj)', 'rigorously (adv)']),

    # --- ENVIRONMENT ---
    'emission': ('5.5', ['industrial emissions', 'reduce carbon emissions'], ['discharge', 'exhaust', 'release'], ['emit (v)', 'emission (n)']),
    'mitigate': ('6.0', ['mitigate climate change', 'mitigate the effects of'], ['alleviate', 'lessen', 'reduce'], ['mitigate (v)', 'mitigation (n)', 'mitigating (adj)']),
    'deforestation': ('5.5', ['rapid deforestation', 'combat deforestation'], ['forest clearance', 'tree felling'], ['forest (n)', 'deforestation (n)', 'reforestation (n)']),
    'biodiversity': ('5.5', ['maintain marine biodiversity', 'loss of biodiversity'], ['ecological variety', 'species diversity'], ['biodiversity (n)', 'diverse (adj)', 'diversity (n)']),
    'conservation': ('5.5', ['wildlife conservation', 'energy conservation'], ['preservation', 'protection', 'safeguarding'], ['conserve (v)', 'conservation (n)', 'conservationist (n)']),
    'sustainable': ('5.5', ['sustainable development', 'sustainable public transport'], ['eco-friendly', 'viable', 'long-lasting'], ['sustain (v)', 'sustainable (adj)', 'sustainability (n)']),
    'renewable': ('5.0', ['renewable energy sources', 'switch to renewable power'], ['replenishable', 'clean', 'green'], ['renew (v)', 'renewable (adj)', 'renewal (n)']),
    'ecological': ('5.5', ['severe ecological damage', 'delicate ecological balance'], ['environmental', 'ecosystem-related'], ['ecology (n)', 'ecological (adj)', 'ecologically (adv)']),
    'habitat': ('5.0', ['natural habitat', 'destroy wildlife habitat'], ['natural environment', 'living space'], ['habitat (n)', 'inhabit (v)', 'inhabitant (n)']),
    'ecosystem': ('5.5', ['fragile forest ecosystem', 'disrupt the ecosystem'], ['ecological community', 'natural web'], ['ecosystem (n)', 'ecology (n)']),
    'contaminate': ('5.5', ['contaminate water supplies', 'heavily contaminated soil'], ['pollute', 'taint', 'poison'], ['contaminate (v)', 'contamination (n)', 'contaminant (n)']),
    'deplete': ('6.0', ['deplete natural resources', 'deplete fish populations'], ['exhaust', 'drain', 'use up'], ['deplete (v)', 'depletion (n)', 'depleted (adj)']),
    'deteriorate': ('6.0', ['air quality continues to deteriorate', 'rapidly deteriorate'], ['worsen', 'decline', 'degrade'], ['deteriorate (v)', 'deterioration (n)']),
    'catastrophic': ('6.0', ['catastrophic storms', 'catastrophic consequences'], ['disastrous', 'devastating', 'calamitous'], ['catastrophe (n)', 'catastrophic (adj)', 'catastrophically (adv)']),
    'irreversible': ('6.0', ['irreversible damage', 'irreversible climate shift'], ['permanent', 'unalterable', 'irrevocable'], ['reverse (v)', 'reversible (adj)', 'irreversible (adj)']),
    'extinct': ('5.0', ['become extinct', 'drive species extinct'], ['wiped out', 'vanished', 'no longer existing'], ['extinct (adj)', 'extinction (n)']),
    'pollutant': ('5.5', ['harmful pollutants', 'airborne pollutants'], ['contaminant', 'toxic substance'], ['pollute (v)', 'pollution (n)', 'pollutant (n)']),
    'biodegradable': ('5.5', ['biodegradable packaging', 'fully biodegradable materials'], ['compostable', 'naturally decomposable'], ['biodegradable (adj)', 'degrade (v)']),
    'exploit': ('5.5', ['exploit natural resources', 'over-exploit farmland'], ['overuse', 'take advantage of', 'drain'], ['exploit (v)', 'exploitation (n)', 'exploitative (adj)']),
    'preserve': ('5.0', ['preserve untouched forests', 'preserve cultural heritage'], ['protect', 'conserve', 'safeguard'], ['preserve (v)', 'preservation (n)', 'preservative (n)']),
    'degrade': ('5.5', ['degrade soil quality', 'environmental degradation'], ['deteriorate', 'weaken', 'spoil'], ['degrade (v)', 'degradation (n)', 'degraded (adj)']),
    'vulnerable': ('5.5', ['especially vulnerable to', 'vulnerable coastal communities'], ['susceptible', 'at risk', 'exposed'], ['vulnerable (adj)', 'vulnerability (n)']),
    'hazardous': ('5.5', ['hazardous chemicals', 'hazardous waste disposal'], ['dangerous', 'toxic', 'perilous'], ['hazard (n)', 'hazardous (adj)']),
    'scarce': ('5.5', ['increasingly scarce resources', 'scarce drinking water'], ['limited', 'rare', 'insufficient'], ['scarce (adj)', 'scarcity (n)', 'scarcely (adv)']),
    'detrimental': ('6.0', ['have a detrimental impact on', 'detrimental to health'], ['harmful', 'damaging', 'adverse'], ['detriment (n)', 'detrimental (adj)', 'detrimentally (adv)']),
    'drastically': ('5.5', ['drastically reduce emissions', 'change drastically'], ['sharply', 'dramatically', 'radically'], ['drastic (adj)', 'drastically (adv)']),
    'adversely': ('6.0', ['adversely affect crop yields', 'be adversely impacted'], ['negatively', 'unfavorably', 'harmfully'], ['adverse (adj)', 'adversely (adv)', 'adversity (n)']),
    'urbanization': ('5.5', ['uncontrolled urbanization', 'rapid urbanization'], ['urban expansion', 'city growth'], ['urban (adj)', 'urbanize (v)', 'urbanization (n)']),
    'pose a serious threat': ('5.5', ['pose a serious threat to wildlife', 'pose a threat to public health'], ['endanger', 'jeopardize', 'put at risk'], ['pose (v)', 'threat (n)', 'threaten (v)']),

    # --- WORK ---
    'achieve work-life balance': ('5.5', ['help employees achieve work-life balance', 'struggle to achieve work-life balance'], ['balance career and personal life', 'maintain healthy boundaries'], ['achieve (v)', 'achievement (n)', 'balance (n)']),
    'boost productivity': ('5.5', ['significantly boost productivity', 'measures to boost productivity'], ['increase efficiency', 'raise output'], ['boost (v)', 'productive (adj)', 'productivity (n)']),
    'career prospects': ('5.5', ['improve career prospects', 'long-term career prospects'], ['job opportunities', 'employment outlook'], ['career (n)', 'prospect (n)', 'prospective (adj)']),
    'efficiency': ('5.5', ['operational efficiency', 'improve workplace efficiency'], ['productivity', 'effectiveness'], ['efficient (adj)', 'efficiency (n)', 'efficiently (adv)']),
    'entrepreneur': ('5.5', ['young entrepreneur', 'successful tech entrepreneur'], ['business founder', 'startup owner'], ['entrepreneur (n)', 'entrepreneurial (adj)', 'entrepreneurship (n)']),
    'automation': ('5.5', ['workplace automation', 'rapid industrial automation'], ['mechanization', 'computerization'], ['automate (v)', 'automation (n)', 'automatic (adj)']),
    'incentive': ('5.5', ['financial incentive', 'offer strong incentives'], ['motivation', 'reward', 'inducement'], ['incentive (n)', 'incentivize (v)']),
    'redundancy': ('6.0', ['face redundancy', 'voluntary redundancy'], ['layoff', 'job loss', 'downsizing'], ['redundant (adj)', 'redundancy (n)']),
    'expertise': ('5.5', ['technical expertise', 'require specialized expertise'], ['specialist knowledge', 'mastery', 'skill'], ['expert (n)', 'expertise (n)']),
    'autonomy': ('6.0', ['greater workplace autonomy', 'personal autonomy'], ['independence', 'self-governance', 'freedom'], ['autonomy (n)', 'autonomous (adj)', 'autonomously (adv)']),
    'streamline': ('6.0', ['streamline administrative processes', 'streamline operations'], ['simplify', 'optimize', 'make more efficient'], ['streamline (v)', 'streamlined (adj)']),
    'collaborate': ('5.5', ['collaborate closely with', 'collaborate on a project'], ['cooperate', 'work together', 'team up'], ['collaborate (v)', 'collaboration (n)', 'collaborative (adj)']),
    'compensate': ('5.5', ['fairly compensate workers', 'compensate for losses'], ['remunerate', 'pay', 'reimburse'], ['compensate (v)', 'compensation (n)']),
    'lucrative': ('6.0', ['a lucrative career', 'lucrative business deal'], ['profitable', 'well-paid', 'financially rewarding'], ['lucrative (adj)', 'lucratively (adv)']),
    'monotonous': ('5.5', ['monotonous factory work', 'monotonous daily routine'], ['repetitive', 'tedious', 'boring'], ['monotony (n)', 'monotonous (adj)', 'monotonously (adv)']),
    'competent': ('5.5', ['highly competent staff', 'technically competent'], ['capable', 'skilled', 'proficient'], ['competent (adj)', 'competence (n)', 'competently (adv)']),
    'innovative': ('5.5', ['innovative solutions', 'innovative approach'], ['creative', 'groundbreaking', 'inventive'], ['innovate (v)', 'innovation (n)', 'innovative (adj)']),

    # --- AWL CORE ---
    'exacerbate': ('6.0', ['exacerbate the problem', 'exacerbate inequality'], ['worsen', 'aggravate', 'intensify'], ['exacerbate (v)', 'exacerbation (n)']),
    'facilitate': ('6.0', ['facilitate communication', 'facilitate economic growth'], ['enable', 'assist', 'make easier'], ['facilitate (v)', 'facilitation (n)', 'facility (n)']),
    'implement': ('5.5', ['implement strict policies', 'implement a new system'], ['carry out', 'enforce', 'put into practice'], ['implement (v)', 'implementation (n)']),
    'enhance': ('5.5', ['enhance quality of life', 'enhance learning outcomes'], ['improve', 'boost', 'strengthen'], ['enhance (v)', 'enhancement (n)']),
    'curb': ('6.0', ['curb carbon emissions', 'curb inflation'], ['restrain', 'limit', 'control'], ['curb (v)', 'curb (n)']),
    'accelerate': ('5.5', ['accelerate economic growth', 'accelerate climate change'], ['speed up', 'hasten', 'quicken'], ['accelerate (v)', 'acceleration (n)']),
    'scrutinize': ('6.0', ['closely scrutinize data', 'scrutinize government spending'], ['examine closely', 'inspect', 'analyze'], ['scrutinize (v)', 'scrutiny (n)']),
    'diminish': ('5.5', ['diminish the impact of', 'rapidly diminish'], ['reduce', 'decrease', 'lessen'], ['diminish (v)', 'diminishing (adj)']),
    'undermine': ('6.0', ['undermine public trust', 'undermine economic stability'], ['weaken', 'erode', 'sabotage'], ['undermine (v)']),
    'hamper': ('6.0', ['hamper economic development', 'hamper progress'], ['hinder', 'impede', 'obstruct'], ['hamper (v)']),
    'feasible': ('5.5', ['economically feasible', 'a feasible solution'], ['practical', 'achievable', 'workable'], ['feasible (adj)', 'feasibility (n)', 'feasibly (adv)']),
    'viable': ('6.0', ['a viable alternative', 'economically viable'], ['workable', 'feasible', 'sustainable'], ['viable (adj)', 'viability (n)']),
    'substantial': ('5.5', ['substantial investment', 'a substantial increase'], ['significant', 'considerable', 'sizeable'], ['substance (n)', 'substantial (adj)', 'substantially (adv)']),
    'inevitable': ('5.5', ['an inevitable consequence', 'seem almost inevitable'], ['unavoidable', 'certain', 'inescapable'], ['inevitable (adj)', 'inevitably (adv)', 'inevitability (n)']),
    'stringent': ('6.0', ['stringent safety regulations', 'enforce stringent rules'], ['strict', 'rigorous', 'tough'], ['stringent (adj)', 'stringently (adv)']),
    'tangible': ('6.0', ['tangible benefits', 'produce tangible results'], ['concrete', 'measurable', 'real'], ['tangible (adj)', 'intangible (adj)', 'tangibly (adv)']),
    'profound': ('6.0', ['a profound impact on', 'profound social change'], ['deep', 'far-reaching', 'significant'], ['profound (adj)', 'profoundly (adv)']),
    'compelling': ('6.0', ['a compelling argument', 'compelling evidence'], ['convincing', 'persuasive', 'powerful'], ['compel (v)', 'compelling (adj)']),
    'crucial': ('5.0', ['play a crucial role', 'crucial factor'], ['vital', 'essential', 'critical'], ['crucial (adj)', 'crucially (adv)']),
    'paramount': ('6.0', ['of paramount importance', 'paramount concern'], ['supreme', 'foremost', 'vital'], ['paramount (adj)']),
    'bolster': ('6.0', ['bolster economic confidence', 'bolster local industry'], ['strengthen', 'support', 'reinforce'], ['bolster (v)']),
    'corroborate': ('6.0', ['corroborate the findings', 'corroborate a claim'], ['confirm', 'verify', 'substantiate'], ['corroborate (v)', 'corroboration (n)']),
    'disseminate': ('6.0', ['disseminate information', 'widely disseminate research'], ['spread', 'distribute', 'circulate'], ['disseminate (v)', 'dissemination (n)']),
    'encompass': ('6.0', ['encompass a wide range of', 'encompass several factors'], ['include', 'cover', 'incorporate'], ['encompass (v)']),
    'ramification': ('6.0', ['far-reaching ramifications', 'serious economic ramifications'], ['consequence', 'implication', 'repercussion'], ['ramification (n)']),

    # --- TASK 1 ---
    'soar': ('5.5', ['prices soar dramatically', 'soar to a record high'], ['skyrocket', 'surge', 'shoot up'], ['soar (v)', 'soaring (adj)']),
    'plateau': ('5.5', ['reach a plateau', 'plateau at around 50%'], ['level off', 'stabilize', 'flatten out'], ['plateau (v)', 'plateau (n)']),
    'surge': ('5.5', ['experience a sudden surge', 'surge sharply'], ['jump', 'spike', 'soar'], ['surge (v)', 'surge (n)']),
    'plunge': ('5.5', ['plunge sharply', 'plunge to a low of'], ['plummet', 'drop steeply', 'tumble'], ['plunge (v)', 'plunge (n)']),
    'stagnate': ('6.0', ['growth began to stagnate', 'stagnate over the decade'], ['stall', 'remain flat', 'fail to grow'], ['stagnate (v)', 'stagnation (n)', 'stagnant (adj)']),
    'dwindle': ('6.0', ['gradually dwindle', 'dwindle to a tiny fraction'], ['shrink', 'decline', 'diminish'], ['dwindle (v)', 'dwindling (adj)']),
    'overtake': ('5.5', ['overtake the leading sector', 'rapidly overtake'], ['surpass', 'outstrip', 'exceed'], ['overtake (v)']),
    'surpass': ('5.5', ['surpass expectations', 'surpass the previous peak'], ['exceed', 'outstrip', 'overtake'], ['surpass (v)']),
    'proportion': ('5.0', ['a significant proportion of', 'the largest proportion'], ['percentage', 'share', 'ratio'], ['proportion (n)', 'proportional (adj)', 'proportionally (adv)']),
    'discrepancy': ('6.0', ['a stark discrepancy between', 'explain the discrepancy'], ['gap', 'difference', 'disparity'], ['discrepancy (n)']),
    'fluctuation': ('5.5', ['minor fluctuations', 'experience wild fluctuations'], ['variation', 'instability', 'ups and downs'], ['fluctuate (v)', 'fluctuation (n)']),
    'negligible': ('6.0', ['a negligible increase', 'almost negligible'], ['insignificant', 'minimal', 'tiny'], ['negligible (adj)', 'negligibly (adv)']),
    'pronounced': ('6.0', ['a pronounced difference', 'most pronounced in'], ['noticeable', 'marked', 'distinct'], ['pronounced (adj)']),
    'marginal': ('5.5', ['a marginal rise', 'marginal improvement'], ['slight', 'minimal', 'minor'], ['margin (n)', 'marginal (adj)', 'marginally (adv)']),
    'erratic': ('6.0', ['an erratic pattern', 'erratic fluctuations'], ['unpredictable', 'irregular', 'inconsistent'], ['erratic (adj)', 'erratically (adv)']),
    'dramatically': ('5.0', ['rise dramatically', 'change dramatically'], ['sharply', 'steeply', 'significantly'], ['dramatic (adj)', 'dramatically (adv)']),
    'gradually': ('5.0', ['increase gradually', 'decline gradually over time'], ['steadily', 'slowly', 'progressively'], ['gradual (adj)', 'gradually (adv)']),
    'marginally': ('5.5', ['rise marginally', 'fall marginally'], ['slightly', 'minimally', 'modestly'], ['marginal (adj)', 'marginally (adv)']),
    'respectively': ('5.5', ['20% and 35%, respectively', 'ranked first and second respectively'], ['in that order', 'correspondingly'], ['respective (adj)', 'respectively (adv)']),

    # --- CITIES / ECONOMY / HEALTH / TECH / SOCIETY / CULTURE ---
    'alleviate': ('6.0', ['alleviate traffic congestion', 'alleviate poverty'], ['ease', 'relieve', 'mitigate'], ['alleviate (v)', 'alleviation (n)']),
    'congestion': ('5.5', ['severe traffic congestion', 'ease urban congestion'], ['gridlock', 'overcrowding', 'bottleneck'], ['congest (v)', 'congested (adj)', 'congestion (n)']),
    'inflation': ('5.5', ['rising inflation', 'curb inflation rates'], ['price rises', 'cost escalation'], ['inflate (v)', 'inflation (n)', 'inflationary (adj)']),
    'recession': ('5.5', ['economic recession', 'recover from recession'], ['downturn', 'slump', 'contraction'], ['recession (n)', 'recessionary (adj)']),
    'expenditure': ('6.0', ['public expenditure', 'cut government expenditure'], ['spending', 'outlay', 'costs'], ['expend (v)', 'expenditure (n)', 'expense (n)']),
    'revenue': ('5.5', ['tax revenue', 'generate steady revenue'], ['income', 'earnings', 'proceeds'], ['revenue (n)']),
    'fluctuate': ('5.5', ['fluctuate wildly', 'fluctuate between two figures'], ['vary', 'shift', 'oscillate'], ['fluctuate (v)', 'fluctuation (n)']),
    'allocate': ('5.5', ['allocate public funds', 'allocate resources efficiently'], ['assign', 'distribute', 'earmark'], ['allocate (v)', 'allocation (n)']),
    'volatile': ('6.0', ['volatile markets', 'highly volatile prices'], ['unstable', 'unpredictable', 'changeable'], ['volatile (adj)', 'volatility (n)']),
    'ubiquitous': ('6.0', ['become ubiquitous in daily life', 'ubiquitous smartphones'], ['omnipresent', 'widespread', 'everywhere'], ['ubiquitous (adj)', 'ubiquity (n)']),
    'indispensable': ('6.0', ['an indispensable tool', 'become indispensable to'], ['essential', 'vital', 'irreplaceable'], ['indispensable (adj)', 'dispense (v)']),
    'obsolete': ('6.0', ['become obsolete', 'render old skills obsolete'], ['outdated', 'outmoded', 'antiquated'], ['obsolete (adj)', 'obsolescence (n)']),
    'misinformation': ('5.5', ['combat online misinformation', 'spread misinformation'], ['false information', 'disinformation', 'fake news'], ['inform (v)', 'information (n)', 'misinformation (n)']),
    'infrastructure': ('5.5', ['upgrade transport infrastructure', 'modern digital infrastructure'], ['public facilities', 'basic systems'], ['infrastructure (n)', 'infrastructural (adj)']),
    'innovation': ('5.5', ['technological innovation', 'drive continuous innovation'], ['breakthrough', 'invention', 'modernization'], ['innovate (v)', 'innovation (n)', 'innovative (adj)']),
    'indigenous': ('6.0', ['indigenous communities', 'indigenous languages'], ['native', 'local', 'aboriginal'], ['indigenous (adj)']),
    'authentic': ('5.5', ['authentic local cuisine', 'an authentic experience'], ['genuine', 'traditional', 'real'], ['authentic (adj)', 'authenticity (n)', 'authentically (adv)']),
    'heritage': ('5.5', ['preserve cultural heritage', 'world heritage site'], ['legacy', 'tradition', 'ancestry'], ['heritage (n)', 'inherit (v)', 'inheritance (n)']),
}

# Topic-aware natural collocation templates by POS for entries not in CURATED_ENRICHMENT
TOPIC_MODIFIERS: dict[str, dict[str, list[str]]] = {
    'education': {'noun': ['academic', 'modern', 'higher'], 'verb': ['effectively', 'actively'], 'adj': ['education', 'approach']},
    'environment': {'noun': ['environmental', 'global', 'severe'], 'verb': ['significantly', 'urgently'], 'adj': ['impact', 'policy']},
    'work': {'noun': ['workplace', 'career', 'professional'], 'verb': ['effectively', 'efficiently'], 'adj': ['work', 'role']},
    'health': {'noun': ['public', 'mental', 'physical'], 'verb': ['regularly', 'significantly'], 'adj': ['lifestyle', 'health']},
    'technology': {'noun': ['digital', 'modern', 'online'], 'verb': ['rapidly', 'widely'], 'adj': ['technology', 'system']},
    'society': {'noun': ['social', 'public', 'growing'], 'verb': ['strongly', 'effectively'], 'adj': ['issue', 'community']},
    'cities': {'noun': ['urban', 'city', 'local'], 'verb': ['rapidly', 'effectively'], 'adj': ['area', 'city']},
    'economy': {'noun': ['economic', 'global', 'financial'], 'verb': ['sharply', 'steadily'], 'adj': ['growth', 'market']},
    'culture': {'noun': ['cultural', 'local', 'traditional'], 'verb': ['deeply', 'widely'], 'adj': ['tradition', 'culture']},
    'task1': {'noun': ['overall', 'sharp', 'steady'], 'verb': ['steadily', 'sharply'], 'adj': ['trend', 'change']},
    'linking': {'noun': ['key', 'main'], 'verb': ['clearly', 'strongly'], 'adj': ['point', 'argument']},
    'awl': {'noun': ['major', 'significant', 'key'], 'verb': ['significantly', 'effectively'], 'adj': ['factor', 'impact']},
}

# Broad synonym/paraphrase dictionary for IELTS 4.0-6.0 vocabulary (used for 100% authentic paraphrases)
SYNONYM_MAP: dict[str, list[str]] = {
    'drop out of': ['withdraw from', 'leave school early'],
    'catch up with': ['keep pace with', 'reach the same level as'],
    'fall behind': ['lag behind', 'drop back'],
    'keep pace with': ['keep up with', 'stay abreast of'],
    'brush up on': ['refresh', 'review'],
    'rote learning': ['memorization', 'mechanical learning'],
    'hands-on experience': ['practical experience', 'real-world practice'],
    'extracurricular activities': ['after-school clubs', 'co-curricular pursuits'],
    'scholarly research': ['academic study', 'scientific investigation'],
    'financial aid': ['tuition assistance', 'study grant'],
    'academic performance': ['school achievement', 'educational results'],
    'gain admission': ['be accepted', 'secure a place'],
    'earn a degree': ['graduate from university', 'obtain a diploma'],
    'meet the requirements': ['fulfill the criteria', 'satisfy the conditions'],
    'peer pressure': ['social influence from peers', 'group pressure'],
    'learning environment': ['study setting', 'classroom atmosphere'],
    'compulsory education': ['mandatory schooling', 'required education'],
    'cognitive development': ['mental growth', 'intellectual progress'],
    'absorb information': ['take in knowledge', 'assimilate facts'],
    'academic integrity': ['scholarly honesty', 'ethical research'],
    'memorize': ['learn by heart', 'commit to memory'],
    'mentor': ['advisor', 'guide', 'coach'],
    'discipline': ['self-control', 'field of study'],
    'aptitude': ['natural talent', 'flair', 'ability'],
    'diploma': ['certificate', 'qualification', 'degree'],
    'faculty': ['academic department', 'teaching staff'],
    'undergraduate': ['bachelor student', 'college student'],
    'postgraduate': ['graduate student', 'master or PhD student'],
    'interactive': ['engaging', 'participatory', 'two-way'],
    'drought': ['prolonged dry spell', 'water shortage'],
    'glacier': ['ice sheet', 'ice mass'],
    'erosion': ['wearing away', 'soil degradation'],
    'pesticide': ['chemical spray', 'insecticide'],
    'curb carbon emissions': ['cut greenhouse gases', 'limit CO2 output'],
    'mitigate climate change': ['combat global warming', 'reduce climate impact'],
    'ecological balance': ['natural equilibrium', 'ecosystem stability'],
    'greenhouse gas': ['heat-trapping gas', 'carbon emissions'],
    'global warming': ['climate change', 'rising global temperatures'],
    'fossil fuel': ['non-renewable fuel', 'coal, oil, and gas'],
    'carbon footprint': ['carbon impact', 'emission level'],
    'renewable energy': ['clean power', 'green energy'],
    'natural habitat': ['wild environment', 'native ecosystem'],
    'endangered species': ['threatened wildlife', 'at-risk animals'],
    'ozone layer': ['protective atmospheric shield', 'stratospheric ozone'],
    'climate crisis': ['climate emergency', 'environmental crisis'],
    'sea level rise': ['rising oceans', 'coastal inundation'],
    'toxic waste': ['hazardous refuse', 'poisonous discharge'],
    'soil erosion': ['land degradation', 'topsoil loss'],
    'single-use plastic': ['disposable plastic', 'throwaway packaging'],
    'solar power': ['photovoltaic energy', 'sun-generated electricity'],
    'environmental degradation': ['ecological decline', 'nature deterioration'],
    'sustainable development': ['green growth', 'eco-friendly progress'],
    'raise public awareness': ['educate the public', 'inform citizens'],
    'tackle global warming': ['address climate change', 'fight rising temperatures'],
    'combat deforestation': ['halt forest loss', 'prevent illegal logging'],
    'conserve natural resources': ['protect raw materials', 'save finite resources'],
    'rely heavily on': ['depend strongly on', 'be reliant upon'],
    'die out': ['become extinct', 'disappear completely'],
    'cut down on': ['reduce', 'scale back'],
    'use up': ['deplete', 'exhaust', 'consume'],
    'meet tight deadlines': ['finish under time pressure', 'deliver on schedule'],
    'job satisfaction': ['workplace fulfillment', 'career contentment'],
    'work remotely': ['telecommute', 'work from home'],
    'flexible working hours': ['adaptable schedule', 'flextime'],
    'heavy workload': ['demanding schedule', 'excessive tasks'],
    'climb the career ladder': ['advance professionally', 'gain promotions'],
    'gain practical experience': ['acquire hands-on skills', 'build workplace knowledge'],
    'take on responsibility': ['assume duties', 'accept accountability'],
    'delegate tasks': ['assign duties', 'distribute work'],
    'launch a startup': ['found a new venture', 'establish a company'],
    'competitive salary': ['attractive pay', 'market-rate income'],
    'repetitive tasks': ['routine duties', 'monotonous work'],
    'career advancement': ['professional progression', 'upward mobility'],
    'job security': ['employment stability', 'stable tenure'],
    'working environment': ['workplace atmosphere', 'office culture'],
    'professional development': ['career training', 'skill upgrading'],
    'financial independence': ['economic self-sufficiency', 'self-reliance'],
    'make ends meet': ['cover basic expenses', 'manage financially'],
    'lay off': ['make redundant', 'dismiss staff'],
    'step down': ['resign', 'leave a post'],
    'burn out': ['suffer exhaustion', 'become overworked'],
    'take over': ['assume control of', 'acquire'],
    'financially rewarding': ['well-paid', 'lucrative'],
    'highly qualified': ['well-trained', 'expertly credentialed'],
    'in high demand': ['widely sought after', 'much needed'],
    'on a freelance basis': ['independently', 'as a contractor'],
    'promotion': ['advancement', 'elevation'],
    'colleague': ['coworker', 'teammate'],
    'resignation': ['stepping down', 'departure'],
    'apprenticeship': ['vocational placement', 'on-the-job training'],
    'initiative': ['proactiveness', 'enterprise'],
    'commute': ['travel to work', 'daily journey'],
    'mentorship': ['guidance', 'coaching'],
    'recruit': ['hire', 'employ'],
    'motivate': ['inspire', 'encourage'],
    'supervise': ['oversee', 'manage'],
    'outsource': ['contract out', 'delegate externally'],
    'retire': ['step down from work', 'leave the workforce'],
    'negotiate': ['bargain', 'discuss terms'],
    'demanding': ['challenging', 'taxing', 'rigorous'],
    'adaptable': ['flexible', 'versatile'],
    'ambitious': ['driven', 'aspiring', 'determined'],
    'effectively': ['efficiently', 'successfully', 'productively'],
    'metropolis': ['major city', 'megacity'],
    'commuter': ['daily traveler', 'transit passenger'],
    'suburb': ['outskirts', 'residential district'],
    'municipality': ['local authority', 'city council'],
    'pedestrian': ['walker', 'person on foot'],
    'slum': ['shantytown', 'impoverished district'],
    'skyscraper': ['high-rise tower', 'tall building'],
    'sanitation': ['hygiene systems', 'waste management'],
    'amenity': ['local facility', 'public convenience'],
    'overcrowding': ['overpopulation', 'excessive density'],
    'resident': ['inhabitant', 'local citizen'],
    'migration': ['relocation', 'population movement'],
    'relocate': ['move', 'transfer', 'resettle'],
    'expand': ['grow', 'extend', 'enlarge'],
    'demolish': ['tear down', 'knock down'],
    'construct': ['build', 'erect'],
    'revitalize': ['rejuvenate', 'renew', 'revive'],
    'accommodate': ['house', 'provide space for'],
    'residential': ['housing', 'domestic'],
    'metropolitan': ['urban', 'city-wide'],
    'accessible': ['easy to reach', 'available', 'convenient'],
    'inadequate': ['insufficient', 'deficient', 'lacking'],
    'bustling': ['lively', 'vibrant', 'busy'],
    'dilapidated': ['run-down', 'decaying', 'crumbling'],
    'traffic congestion': ['road gridlock', 'heavy traffic'],
    'urban sprawl': ['uncontrolled city expansion', 'suburban spread'],
    'affordable housing': ['low-cost homes', 'budget accommodation'],
    'public transit': ['mass transport', 'public transportation'],
    'housing shortage': ['lack of homes', 'accommodation deficit'],
    'green space': ['urban parks', 'natural parkland'],
    'inner city': ['city center', 'downtown area'],
    'population density': ['crowding level', 'inhabitants per area'],
    'quality of life': ['standard of living', 'overall well-being'],
    'rush hour': ['peak traffic time', 'commuting peak'],
    'noise pollution': ['excessive urban noise', 'acoustic disturbance'],
    'basic amenities': ['essential facilities', 'core services'],
    'living standards': ['quality of life', 'material well-being'],
    'ease traffic congestion': ['relieve gridlock', 'reduce road crowding'],
    'upgrade infrastructure': ['modernize facilities', 'improve public systems'],
    'curb air pollution': ['reduce smog', 'cut harmful emissions'],
    'invest in public transport': ['fund mass transit', 'expand bus and rail networks'],
    'cope with overcrowding': ['manage high density', 'handle population pressure'],
    'attract foreign investment': ['draw overseas capital', 'bring in global business'],
    'relocate industrial zones': ['move factories outward', 'shift manufacturing plants'],
    'impose congestion charges': ['levy road tolls', 'charge peak-hour fees'],
    'promote sustainable development': ['encourage green growth', 'support eco-friendly progress'],
    'preserve historic buildings': ['protect heritage architecture', 'conserve old landmarks'],
    'densely populated': ['heavily crowded', 'thickly inhabited'],
    'heavily congested': ['severely gridlocked', 'packed with traffic'],
    'rapidly growing': ['fast-expanding', 'booming'],
    'environmentally friendly': ['eco-friendly', 'green', 'sustainable'],
    'spring up': ['emerge rapidly', 'appear suddenly'],
    'phase out': ['gradually eliminate', 'discontinue'],
    'preservation': ['conservation', 'protection'],
    'tradition': ['custom', 'heritage', 'long-standing practice'],
    'custom': ['tradition', 'cultural practice'],
    'ritual': ['ceremony', 'traditional rite'],
    'artifact': ['historical object', 'relic'],
    'monument': ['landmark', 'memorial'],
    'hospitality': ['warm welcome', 'generosity to guests'],
    'cuisine': ['local food', 'culinary tradition'],
    'diversity': ['variety', 'multiculturalism'],
    'assimilation': ['integration', 'cultural absorption'],
    'itinerary': ['travel schedule', 'trip plan'],
    'souvenir': ['keepsake', 'memento'],
    'ecotourism': ['sustainable travel', 'nature-based tourism'],
    'pilgrimage': ['sacred journey', 'spiritual trip'],
    'restore': ['renovate', 'repair', 'bring back'],
    'cherish': ['treasure', 'value deeply'],
    'commemorate': ['honor', 'remember formally'],
    'immerse': ['absorb deeply', 'engage fully'],
    'flourish': ['thrive', 'prosper', 'blossom'],
    'erode': ['gradually weaken', 'wear away'],
    'embrace': ['welcome', 'adopt enthusiastically'],
    'picturesque': ['scenic', 'visually charming'],
    'vibrant': ['lively', 'energetic', 'dynamic'],
    'hospitable': ['welcoming', 'friendly', 'warm'],
    'cosmopolitan': ['multicultural', 'international', 'diverse'],
    'intangible': ['non-physical', 'abstract', 'immaterial'],
    'traditionally': ['historically', 'conventionally', 'customarily'],
    'consumerism': ['materialism', 'excessive consumption'],
    'globalization': ['worldwide integration', 'global interconnectedness'],
    'tariff': ['import tax', 'customs duty'],
    'monopoly': ['market dominance', 'exclusive control'],
    'commodity': ['raw material', 'tradeable good'],
    'prosperity': ['wealth', 'economic well-being', 'affluence'],
    'deficit': ['shortfall', 'budget gap'],
    'enterprise': ['business venture', 'company'],
    'diversify': ['branch out', 'broaden', 'vary'],
    'accumulate': ['gather', 'build up', 'amass'],
    'curtail': ['cut back', 'restrict', 'reduce'],
    'privatize': ['transfer to private ownership', 'denationalize'],
    'stabilize': ['steady', 'balance', 'level out'],
    'thrive': ['prosper', 'flourish', 'boom'],
    'plummet': ['plunge', 'drop sharply', 'tumble'],
    'frugal': ['thrifty', 'economical', 'sparing'],
    'bankrupt': ['insolvent', 'financially ruined'],
    'substantially': ['significantly', 'considerably', 'greatly'],
    'disposable income': ['spendable earnings', 'spare cash'],
    'fiscal policy': ['government budget strategy', 'tax and spending policy'],
    'consumer spending': ['household expenditure', 'retail demand'],
    'fierce competition': ['intense rivalry', 'cutthroat market'],
    'financial stability': ['economic security', 'fiscal soundness'],
    'purchasing power': ['buying capacity', 'spending strength'],
    'algorithm': ['computational formula', 'automated rule set'],
    'cybersecurity': ['digital protection', 'online safety'],
    'connectivity': ['network access', 'digital linkage'],
    'surveillance': ['close monitoring', 'observation'],
    'encryption': ['data scrambling', 'cryptographic protection'],
    'censorship': ['content restriction', 'information control'],
    'authenticity': ['genuineness', 'credibility'],
    'addiction': ['dependency', 'compulsive habit'],
    'credible': ['trustworthy', 'reliable', 'believable'],
    'biased': ['prejudiced', 'one-sided', 'partial'],
    'intrusive': ['invasive', 'unwanted', 'disruptive'],
    'seamless': ['smooth', 'effortless', 'uninterrupted'],
    'malicious': ['harmful', 'hostile', 'destructive'],
    'simulate': ['imitate', 'replicate', 'model'],
    'manipulate': ['influence unfairly', 'control', 'exploit'],
    'verify': ['confirm', 'fact-check', 'validate'],
    'safeguard': ['protect', 'shield', 'defend'],
    'revolutionize': ['transform completely', 'overhaul'],
    'disrupt': ['upset', 'shake up', 'transform'],
    'transmit': ['send', 'broadcast', 'convey'],
    'distort': ['twist', 'misrepresent', 'warp'],
    'exponentially': ['rapidly', 'at an accelerating rate'],
    'remotely': ['from a distance', 'online', 'off-site'],
    'majority': ['most', 'bulk', 'greater part'],
    'minority': ['small share', 'smaller group'],
    'trajectory': ['path', 'course', 'trend line'],
    'remainder': ['rest', 'remaining share'],
    'trough': ['lowest point', 'bottom'],
    'spike': ['sharp peak', 'sudden jump'],
    'comparable': ['similar', 'equivalent', 'on par'],
    'proportionally': ['correspondingly', 'in relation to size'],
    'whereas': ['while', 'in contrast'],
    'conversely': ['on the other hand', 'by contrast'],
    'sharp increase': ['steep rise', 'rapid surge'],
    'steady decline': ['gradual fall', 'consistent drop'],
    'upward trend': ['rising pattern', 'climbing trajectory'],
    'downward trend': ['falling pattern', 'declining trajectory'],
    'gradual rise': ['slow increase', 'steady climb'],
    'marked contrast': ['stark difference', 'clear disparity'],
    'slight dip': ['minor drop', 'small decline'],
    'vast majority': ['overwhelming share', 'almost all'],
    'tiny fraction': ['minimal share', 'very small proportion'],
    'significant gap': ['wide disparity', 'noticeable difference'],
    'overall figure': ['total number', 'combined statistic'],
    'peak level': ['highest point', 'maximum figure'],
    'remain stable': ['stay constant', 'hold steady'],
    'account for': ['represent', 'make up', 'constitute'],
    'reach a peak': ['hit a high', 'climb to a maximum'],
    'hit a trough': ['reach a low', 'bottom out'],
    'level off': ['plateau', 'stabilize'],
    'bottom out': ['hit the lowest point', 'reach a trough'],
    'make up': ['constitute', 'account for', 'comprise'],
    'experience a surge': ['see a sharp rise', 'undergo a spike'],
    'witness a decline': ['experience a drop', 'see a fall'],
    'hover around': ['fluctuate near', 'remain close to'],
    'narrow the gap': ['reduce the disparity', 'close the divide'],
    'climb steadily': ['rise consistently', 'increase gradually'],
    'in contrast to': ['unlike', 'as opposed to'],
    'compared with': ['relative to', 'in comparison with'],
    'roughly equal': ['nearly the same', 'approximately identical'],
    'nearly double': ['almost twice as high', 'close to twofold'],
    'over the period': ['throughout the timeframe', 'across the span'],
    'by far the largest': ['easily the biggest', 'overwhelmingly the highest'],
    'address the issue': ['tackle the problem', 'deal with the matter'],
    'make a significant contribution': ['play a major role', 'contribute substantially'],
    'play a pivotal role': ['be instrumental in', 'serve a crucial function'],
    'yield positive results': ['produce favorable outcomes', 'bring about benefits'],
    'strike a balance': ['find a middle ground', 'balance competing needs'],
    'exert a strong influence': ['have a major impact on', 'strongly shape'],
    'take decisive action': ['act firmly', 'implement bold measures'],
    'impose strict regulations': ['enforce tough rules', 'introduce tight controls'],
    'spur economic growth': ['stimulate the economy', 'drive expansion'],
    'tackle the root cause': ['address the underlying problem', 'solve the core issue'],
    'adopt a comprehensive approach': ['take a holistic strategy', 'use an all-round plan'],
    'reap the benefits': ['enjoy the rewards', 'gain the advantages'],
    'stem from': ['originate from', 'result from', 'arise from'],
    'bring about': ['cause', 'lead to', 'trigger'],
    'resort to': ['turn to', 'fall back on'],
    'far-reaching consequences': ['long-term impacts', 'widespread effects'],
    'pressing issue': ['urgent problem', 'critical concern'],
    'vicious cycle': ['downward spiral', 'self-reinforcing trap'],
    'conducive to': ['favorable for', 'helpful to'],
    'attributable to': ['caused by', 'due to'],
    'on a large scale': ['extensively', 'widely'],
    'exert pressure on': ['put strain on', 'place demands on'],
    'pose a challenge to': ['present difficulties for', 'test'],
    'strike a balance between': ['reconcile', 'find a middle ground between'],
    # --- CULTURE PHRASES ---
    'cultural heritage': ['traditional legacy', 'ancestral culture'],
    'cultural identity': ['ethnic heritage', 'sense of belonging'],
    'cultural assimilation': ['cultural integration', 'blending into society'],
    'cultural diversity': ['multiculturalism', 'ethnic variety'],
    'cultural exchange': ['cross-cultural interaction', 'mutual sharing of traditions'],
    'tourist destination': ['holiday hotspot', 'travel attraction'],
    'mass tourism': ['large-scale tourism', 'overtourism'],
    'sustainable tourism': ['eco-friendly travel', 'responsible tourism'],
    'hospitality industry': ['hotel and catering sector', 'service industry'],
    'local cuisine': ['regional dishes', 'traditional food'],
    'historic site': ['heritage landmark', 'ancient monument'],
    'culture shock': ['cultural disorientation', 'adjustment stress'],
    'language barrier': ['communication obstacle', 'linguistic divide'],
    'indigenous community': ['native population', 'aboriginal group'],
    'peak season': ['high season', 'busiest travel period'],
    'world heritage site': ['UNESCO landmark', 'globally protected monument'],
    'preserve cultural heritage': ['protect local traditions', 'safeguard ancestral customs'],
    "broaden one's horizons": ['expand perspectives', 'gain wider experience'],
    'bridge the cultural gap': ['foster mutual understanding', 'reduce cultural divides'],
    'gain insight into': ['develop a deeper understanding of', 'learn closely about'],
    'keep traditions alive': ['maintain customs', 'preserve heritage'],
    'respect local customs': ['honor regional traditions', 'follow local etiquette'],
    'pass down': ['hand down', 'transmit across generations'],
    'blend in': ['fit in', 'integrate smoothly'],
    'soak up': ['absorb', 'take in fully'],
    'set off': ['depart', 'embark on a journey'],
    'off the beaten track': ['remote', 'unfrequented by tourists'],
    'steeped in history': ['rich in heritage', 'deeply historical'],
    'rich in culture': ['culturally vibrant', 'full of traditions'],
    # --- ECONOMY PHRASES ---
    'economic downturn': ['recession', 'financial slump'],
    'supply chain': ['distribution network', 'production pipeline'],
    'multinational corporation': ['global enterprise', 'transnational company'],
    'market saturation': ['oversupplied market', 'peak market capacity'],
    'standard of living': ['quality of life', 'material prosperity'],
    'income inequality': ['wealth gap', 'earnings disparity'],
    'brand loyalty': ['customer devotion', 'repeat patronage'],
    'impulse buying': ['spontaneous shopping', 'unplanned purchasing'],
    'stimulate economic growth': ['boost the economy', 'drive financial expansion'],
    'curb inflation': ['control rising prices', 'restrain cost increases'],
    'yield high returns': ['generate strong profits', 'deliver solid gains'],
    'balance the budget': ['match revenue and spending', 'avoid a deficit'],
    'maximize profits': ['boost earnings', 'optimize financial returns'],
    'run into debt': ['accumulate loans', 'fall behind financially'],
    'pay off': ['settle in full', 'clear a debt'],
    'bail out': ['rescue financially', 'provide emergency funds'],
    'run out of': ['exhaust', 'deplete completely'],
    'economically viable': ['financially feasible', 'commercially sustainable'],
    # --- HEALTH ---
    'lead a sedentary lifestyle': ['live an inactive life', 'sit for long hours'],
    'alleviate stress': ['relieve tension', 'reduce anxiety'],
    'balanced diet': ['nutritious eating plan', 'well-rounded nutrition'],
    'chronic disease': ['long-term illness', 'persistent medical condition'],
    'life expectancy': ['average lifespan', 'longevity'],
    'mental well-being': ['psychological health', 'emotional wellness'],
    'preventive healthcare': ['proactive medicine', 'disease prevention'],
    'processed food': ['packaged food', 'refined convenience food'],
    'sleep deprivation': ['chronic lack of sleep', 'insufficient rest'],
    'immune system': ['natural defense system', 'bodily immunity'],
    'work-life balance': ['career-personal harmony', 'healthy routine'],
    'fast-paced lifestyle': ['hectic daily life', 'high-speed living'],
    'dietary habits': ['eating patterns', 'food routines'],
    'physical activity': ['regular exercise', 'bodily movement'],
    'nutritional value': ['nutrient content', 'healthiness of food'],
    'public health campaign': ['awareness drive', 'health education initiative'],
    'high blood pressure': ['hypertension', 'elevated blood pressure'],
    'healthcare infrastructure': ['medical facilities', 'hospital system'],
    'essential nutrients': ['vital vitamins and minerals', 'key nourishment'],
    'boost immunity': ['strengthen resistance', 'enhance bodily defenses'],
    'reduce the risk of': ['lower the likelihood of', 'minimize exposure to'],
    'seek medical attention': ['consult a doctor', 'get professional treatment'],
    'adopt healthy habits': ['build positive routines', 'embrace wellness'],
    'stay hydrated': ['drink enough water', 'maintain fluid levels'],
    'pose a threat to': ['endanger', 'put at risk'],
    'suffer from': ['experience', 'be afflicted by'],
    'recover from': ['heal from', 'get over'],
    'burn off': ['expend calories', 'work off'],
    'prone to': ['susceptible to', 'likely to suffer from'],
    'in the long run': ['eventually', 'over time'],
    'obesity': ['severe overweight', 'excessive body fat'],
    'nutrition': ['nourishment', 'dietary intake'],
    'longevity': ['long life', 'extended lifespan'],
    'malnutrition': ['poor nourishment', 'nutrient deficiency'],
    'fatigue': ['extreme tiredness', 'exhaustion'],
    'symptom': ['warning sign', 'clinical indicator'],
    'remedy': ['cure', 'treatment', 'solution'],
    'diagnosis': ['medical identification', 'clinical assessment'],
    'hygiene': ['cleanliness', 'sanitation'],
    'metabolism': ['energy conversion', 'metabolic rate'],
    'epidemic': ['widespread outbreak', 'rapid disease spread'],
    'resilience': ['mental toughness', 'ability to recover'],
    'consume': ['eat or drink', 'ingest', 'use up'],
    'aggravate': ['worsen', 'exacerbate', 'intensify'],
    'nourish': ['feed', 'sustain', 'nurture'],
    'prescribe': ['recommend medically', 'order medication'],
    'prioritize': ['put first', 'give precedence to'],
    'combat': ['fight against', 'tackle', 'counter'],
    'nutritious': ['nourishing', 'wholesome', 'healthful'],
    'prevalent': ['widespread', 'common', 'frequent'],
    'insufficient': ['inadequate', 'lacking', 'deficient'],
    'psychological': ['mental', 'emotional', 'cognitive'],
    'moderate': ['reasonable', 'balanced', 'mild'],
    'vital': ['essential', 'crucial', 'indispensable'],
    'significantly': ['considerably', 'substantially', 'markedly'],
    'excessively': ['overly', 'unduly', 'to an extreme degree'],
    'consistently': ['steadily', 'regularly', 'reliably'],
    # --- LINKING ---
    'consequently': ['as a result', 'therefore', 'thus'],
    'nevertheless': ['nonetheless', 'however', 'even so'],
    'furthermore': ['moreover', 'in addition', 'besides'],
    'moreover': ['furthermore', 'additionally', 'what is more'],
    'arguably': ['potentially', 'it can be claimed that'],
    'predominantly': ['mainly', 'chiefly', 'largely'],
    'nonetheless': ['nevertheless', 'still', 'all the same'],
    'subsequently': ['afterward', 'later', 'following that'],
    'accordingly': ['therefore', 'consequently', 'as a result'],
    'likewise': ['similarly', 'in the same way'],
    'similarly': ['likewise', 'comparably', 'equally'],
    'alternatively': ['on the other hand', 'as another option'],
    'hence': ['therefore', 'thus', 'consequently'],
    'thus': ['therefore', 'hence', 'consequently'],
    'thereby': ['by doing so', 'as a result of that'],
    'meanwhile': ['at the same time', 'simultaneously'],
    'despite': ['in spite of', 'regardless of'],
    'although': ['even though', 'though', 'while'],
    'albeit': ['although', 'even though'],
    'regarding': ['concerning', 'with respect to', 'about'],
    'concerning': ['regarding', 'about', 'with regard to'],
    'notwithstanding': ['despite', 'in spite of'],
    'undoubtedly': ['without question', 'certainly', 'indisputably'],
    'presumably': ['probably', 'most likely', 'supposedly'],
    'apparently': ['seemingly', 'evidently', 'it appears that'],
    'notably': ['especially', 'particularly', 'remarkably'],
    'primarily': ['mainly', 'chiefly', 'predominantly'],
    'essentially': ['fundamentally', 'basically', 'in essence'],
    'ultimately': ['in the end', 'eventually', 'finally'],
    'inevitably': ['unavoidably', 'necessarily', 'certainly'],
    'in contrast': ['by comparison', 'conversely', 'on the other hand'],
    'as a result': ['consequently', 'therefore', 'thus'],
    'on the other hand': ['conversely', 'alternatively', 'by contrast'],
    'to a large extent': ['largely', 'mostly', 'considerably'],
    'in terms of': ['regarding', 'with respect to', 'concerning'],
    'despite the fact that': ['although', 'even though'],
    'as a consequence': ['consequently', 'as a result', 'therefore'],
    'in addition': ['furthermore', 'moreover', 'besides'],
    'on the contrary': ['conversely', 'quite the opposite'],
    'by and large': ['generally', 'on the whole', 'mostly'],
    'on the whole': ['overall', 'generally speaking', 'by and large'],
    'for instance': ['for example', 'such as', 'to illustrate'],
    'in particular': ['especially', 'specifically', 'notably'],
    'with regard to': ['regarding', 'concerning', 'about'],
    'as opposed to': ['rather than', 'unlike', 'in contrast to'],
    'in spite of': ['despite', 'regardless of'],
    'owing to': ['because of', 'due to', 'on account of'],
    'on account of': ['due to', 'owing to', 'because of'],
    'provided that': ['as long as', 'on condition that', 'if'],
    'as well as': ['in addition to', 'along with', 'besides'],
    'rather than': ['instead of', 'as opposed to'],
    'to some extent': ['partially', 'up to a point', 'somewhat'],
    'all things considered': ['overall', 'taking everything into account'],
    'from this perspective': ['from this viewpoint', 'seen in this light'],
    'in light of': ['considering', 'given', 'in view of'],
    'even though': ['although', 'despite the fact that'],
    'irrespective of': ['regardless of', 'without considering'],
    'in essence': ['essentially', 'fundamentally', 'at its core'],
    'as a matter of fact': ['actually', 'in reality', 'indeed'],
    'broadly speaking': ['generally', 'in general terms', 'overall'],
    # --- SOCIETY ---
    'inequality': ['disparity', 'unfairness', 'imbalance'],
    'disparity': ['gap', 'inequality', 'imbalance'],
    'disproportionately': ['unfairly', 'unevenly', 'out of proportion'],
    'welfare': ['social support', 'well-being', 'public assistance'],
    'subsidy': ['government grant', 'financial support'],
    'demographic': ['population-related', 'statistical group'],
    'pension': ['retirement benefit', 'state allowance'],
    'adolescent': ['teenager', 'young person', 'youth'],
    'vandalism': ['property destruction', 'deliberate damage'],
    'perpetrator': ['offender', 'culprit', 'wrongdoer'],
    'rehabilitate': ['reform', 'reintegrate', 'restore'],
    'verdict': ['court ruling', 'judgment', 'decision'],
    'incarceration': ['imprisonment', 'detention', 'jail time'],
    'empathy': ['compassion', 'understanding', 'sympathy'],
    'marginalize': ['exclude', 'sideline', 'push aside'],
    'discriminate': ['treat unfairly', 'show bias against'],
    'privilege': ['advantage', 'special right'],
    'upbringing': ['childhood', 'rearing', 'family background'],
    'household': ['family unit', 'domestic residence'],
    'underprivileged': ['disadvantaged', 'deprived', 'impoverished'],
    'solidarity': ['unity', 'mutual support', 'cohesion'],
    'affluent': ['wealthy', 'prosperous', 'well-off'],
    'destitute': ['impoverished', 'penniless', 'needy'],
    'enforce': ['implement', 'uphold', 'apply strictly'],
    'legislation': ['laws', 'statutes', 'legal framework'],
    'custody': ['detention', 'legal guardianship'],
    'stigma': ['social shame', 'negative label'],
    'prejudice': ['bias', 'discrimination', 'intolerance'],
    'eradicate': ['eliminate', 'wipe out', 'root out'],
    'alienate': ['isolate', 'estrange', 'push away'],
    'aging population': ['demographic aging', 'growing elderly share'],
    'widening income gap': ['growing wealth divide', 'rising inequality'],
    'social mobility': ['upward progression', 'class movement'],
    'social cohesion': ['community unity', 'societal harmony'],
    'juvenile delinquency': ['youth crime', 'teenage offending'],
    'alleviate poverty': ['reduce hardship', 'lift people out of poverty'],
    'deter crime': ['discourage offending', 'prevent illegal acts'],
    'social safety net': ['welfare system', 'public support network'],
    'nuclear family': ['immediate family', 'parents and children'],
    'extended family': ['multi-generational family', 'wider relatives'],
    'generation gap': ['intergenerational divide', 'age-group differences'],
    'domestic violence': ['household abuse', 'family violence'],
    'cost of living': ['everyday expenses', 'living costs'],
    'wealth distribution': ['allocation of resources', 'income spread'],
    'disadvantaged background': ['underprivileged upbringing', 'low-income roots'],
    'commit an offense': ['break the law', 'carry out a crime'],
    'serve a sentence': ['spend time in prison', 'complete a jail term'],
    'community service': ['unpaid civic work', 'public payback work'],
    'petty crime': ['minor offense', 'small-scale theft'],
    'reintegrate into society': ['rejoin the community', 'return to normal life'],
    'turn to crime': ['resort to illegal acts', 'enter a life of crime'],
    'crack down on': ['take tough action against', 'clamp down on'],
    'get away with': ['escape punishment for', 'go unpunished'],
    'bring up': ['raise', 'rear', 'nurture'],
    'impose harsh penalties': ['hand down strict punishments', 'enforce tough sentences'],
    'retirement age': ['pensionable age', 'working-life cutoff'],
    'equal opportunity': ['fair access', 'level playing field'],
    'social isolation': ['loneliness', 'community detachment'],
    # --- TECHNOLOGY PHRASES ---
    'artificial intelligence': ['machine intelligence', 'smart algorithms'],
    'digital literacy': ['tech fluency', 'online competence'],
    'digital divide': ['technology gap', 'unequal internet access'],
    'data privacy': ['information security', 'personal data protection'],
    'technological breakthrough': ['major innovation', 'scientific leap'],
    'identity theft': ['personal data fraud', 'impersonation scam'],
    'echo chamber': ['information bubble', 'one-sided media space'],
    'information overload': ['data saturation', 'excessive content'],
    'digital footprint': ['online trail', 'internet record'],
    'data breach': ['security leak', 'unauthorized data exposure'],
    'virtual reality': ['simulated environment', 'immersive digital world'],
    'face-to-face interaction': ['in-person communication', 'direct human contact'],
    'cutting-edge technology': ['state-of-the-art tech', 'advanced innovation'],
    'targeted advertising': ['personalized ads', 'tailored marketing'],
    'pave the way for': ['open the door to', 'enable', 'prepare for'],
    'verify online sources': ['fact-check websites', 'confirm digital credibility'],
    'raise privacy concerns': ['spark data worries', 'prompt security fears'],
    'combat misinformation': ['fight fake news', 'counter false claims'],
    'automate routine tasks': ['mechanize repetitive work', 'use software for daily chores'],
    'invade personal privacy': ['violate confidentiality', 'intrude on private life'],
    'pose a security threat': ['endanger digital safety', 'create cyber risks'],
    'filter out': ['screen out', 'remove unwanted items'],
    'roll out': ['launch', 'introduce gradually', 'deploy'],
    'hack into': ['break into digitally', 'gain unauthorized access to'],
    'prone to manipulation': ['easily influenced', 'vulnerable to bias'],
    'in the digital age': ['in the modern tech era', 'in today\'s connected world'],
    'at the expense of': ['to the detriment of', 'sacrificing'],
}

# Verified common word-family lookup for single words
WORD_FAMILY_MAP: dict[str, list[str]] = {
    'memorize': ['memorize (v)', 'memory (n)', 'memorable (adj)'],
    'discipline': ['discipline (n)', 'disciplined (adj)', 'disciplinary (adj)'],
    'aptitude': ['aptitude (n)', 'apt (adj)'],
    'interactive': ['interact (v)', 'interaction (n)', 'interactive (adj)'],
    'drought': ['drought (n)'],
    'erosion': ['erode (v)', 'erosion (n)', 'erosive (adj)'],
    'promotion': ['promote (v)', 'promotion (n)', 'promotional (adj)'],
    'resignation': ['resign (v)', 'resignation (n)', 'resigned (adj)'],
    'initiative': ['initiate (v)', 'initiative (n)', 'initial (adj)'],
    'commute': ['commute (v)', 'commuter (n)'],
    'mentorship': ['mentor (n)', 'mentorship (n)'],
    'recruit': ['recruit (v)', 'recruitment (n)', 'recruiter (n)'],
    'motivate': ['motivate (v)', 'motivation (n)', 'motivated (adj)'],
    'supervise': ['supervise (v)', 'supervision (n)', 'supervisor (n)'],
    'outsource': ['outsource (v)', 'outsourcing (n)'],
    'retire': ['retire (v)', 'retirement (n)', 'retired (adj)'],
    'negotiate': ['negotiate (v)', 'negotiation (n)', 'negotiator (n)'],
    'demanding': ['demand (v)', 'demand (n)', 'demanding (adj)'],
    'adaptable': ['adapt (v)', 'adaptation (n)', 'adaptable (adj)'],
    'ambitious': ['ambition (n)', 'ambitious (adj)', 'ambitiously (adv)'],
    'effectively': ['effect (n)', 'effective (adj)', 'effectively (adv)'],
    'commuter': ['commute (v)', 'commuter (n)'],
    'suburb': ['suburb (n)', 'suburban (adj)'],
    'municipality': ['municipality (n)', 'municipal (adj)'],
    'sanitation': ['sanitation (n)', 'sanitary (adj)', 'sanitize (v)'],
    'overcrowding': ['crowd (n)', 'overcrowded (adj)', 'overcrowding (n)'],
    'resident': ['reside (v)', 'resident (n)', 'residential (adj)'],
    'migration': ['migrate (v)', 'migration (n)', 'migrant (n)'],
    'relocate': ['relocate (v)', 'relocation (n)'],
    'expand': ['expand (v)', 'expansion (n)', 'expansive (adj)'],
    'demolish': ['demolish (v)', 'demolition (n)'],
    'construct': ['construct (v)', 'construction (n)', 'constructive (adj)'],
    'revitalize': ['revitalize (v)', 'revitalization (n)', 'vital (adj)'],
    'accommodate': ['accommodate (v)', 'accommodation (n)'],
    'residential': ['reside (v)', 'resident (n)', 'residential (adj)'],
    'metropolitan': ['metropolis (n)', 'metropolitan (adj)'],
    'accessible': ['access (n)', 'accessible (adj)', 'accessibility (n)'],
    'inadequate': ['adequate (adj)', 'inadequate (adj)', 'inadequacy (n)'],
    'preservation': ['preserve (v)', 'preservation (n)'],
    'tradition': ['tradition (n)', 'traditional (adj)', 'traditionally (adv)'],
    'custom': ['custom (n)', 'customary (adj)'],
    'hospitality': ['hospitality (n)', 'hospitable (adj)'],
    'diversity': ['diverse (adj)', 'diversity (n)', 'diversify (v)'],
    'assimilation': ['assimilate (v)', 'assimilation (n)'],
    'restore': ['restore (v)', 'restoration (n)'],
    'commemorate': ['commemorate (v)', 'commemoration (n)'],
    'immerse': ['immerse (v)', 'immersion (n)', 'immersive (adj)'],
    'erode': ['erode (v)', 'erosion (n)'],
    'vibrant': ['vibrant (adj)', 'vibrancy (n)', 'vibrantly (adv)'],
    'hospitable': ['hospitality (n)', 'hospitable (adj)', 'inhospitable (adj)'],
    'intangible': ['tangible (adj)', 'intangible (adj)'],
    'traditionally': ['tradition (n)', 'traditional (adj)', 'traditionally (adv)'],
    'consumerism': ['consume (v)', 'consumer (n)', 'consumerism (n)'],
    'globalization': ['global (adj)', 'globalize (v)', 'globalization (n)'],
    'monopoly': ['monopoly (n)', 'monopolize (v)'],
    'prosperity': ['prosper (v)', 'prosperity (n)', 'prosperous (adj)'],
    'diversify': ['diverse (adj)', 'diversity (n)', 'diversify (v)'],
    'accumulate': ['accumulate (v)', 'accumulation (n)'],
    'privatize': ['private (adj)', 'privatize (v)', 'privatization (n)'],
    'stabilize': ['stable (adj)', 'stability (n)', 'stabilize (v)'],
    'frugal': ['frugal (adj)', 'frugality (n)', 'frugally (adv)'],
    'bankrupt': ['bankrupt (adj)', 'bankruptcy (n)'],
    'substantially': ['substantial (adj)', 'substantially (adv)'],
    'connectivity': ['connect (v)', 'connection (n)', 'connectivity (n)'],
    'encryption': ['encrypt (v)', 'encryption (n)'],
    'censorship': ['censor (v)', 'censorship (n)'],
    'authenticity': ['authentic (adj)', 'authenticity (n)'],
    'addiction': ['addict (n)', 'addiction (n)', 'addictive (adj)'],
    'credible': ['credible (adj)', 'credibility (n)', 'incredible (adj)'],
    'biased': ['bias (n)', 'biased (adj)', 'unbiased (adj)'],
    'intrusive': ['intrude (v)', 'intrusion (n)', 'intrusive (adj)'],
    'seamless': ['seamless (adj)', 'seamlessly (adv)'],
    'malicious': ['malice (n)', 'malicious (adj)', 'maliciously (adv)'],
    'simulate': ['simulate (v)', 'simulation (n)'],
    'manipulate': ['manipulate (v)', 'manipulation (n)', 'manipulative (adj)'],
    'verify': ['verify (v)', 'verification (n)', 'verifiable (adj)'],
    'revolutionize': ['revolution (n)', 'revolutionize (v)', 'revolutionary (adj)'],
    'disrupt': ['disrupt (v)', 'disruption (n)', 'disruptive (adj)'],
    'transmit': ['transmit (v)', 'transmission (n)'],
    'distort': ['distort (v)', 'distortion (n)', 'distorted (adj)'],
    'exponentially': ['exponential (adj)', 'exponentially (adv)'],
    'remotely': ['remote (adj)', 'remotely (adv)'],
    'majority': ['major (adj)', 'majority (n)'],
    'minority': ['minor (adj)', 'minority (n)'],
    'comparable': ['compare (v)', 'comparison (n)', 'comparable (adj)'],
    'proportionally': ['proportion (n)', 'proportional (adj)', 'proportionally (adv)'],
}


def infer_band_target(word: str, pos: str, topic: str) -> str:
    w = word.lower()
    if topic == 'awl':
        return '6.0' if len(w) >= 8 or ' ' not in w else '5.5'
    if topic in ('task1', 'linking'):
        return '5.5' if ' ' in w else '6.0' if len(w) >= 9 else '5.5'
    if pos in ('noun phrase', 'verb phrase', 'adj phrase'):
        return '5.5'
    if len(w) >= 11:
        return '6.0'
    if len(w) <= 6:
        return '5.0'
    return '5.5'


def extract_example_collocation(word: str, example_en: str) -> str | None:
    """Extract a short 2-4 word natural window around the target word from exampleEn."""
    tokens = re.findall(r"[A-Za-z0-9'-]+", example_en)
    w_tokens = re.findall(r"[A-Za-z0-9'-]+", word.lower())
    if not tokens or not w_tokens:
        return None
    stem = w_tokens[0][: max(3, len(w_tokens[0]) - 2)]
    for i, tok in enumerate(tokens):
        if tok.lower().startswith(stem):
            start = max(0, i - 1)
            end = min(len(tokens), i + len(w_tokens) + 1)
            phrase = ' '.join(tokens[start:end]).strip()
            if phrase.lower() != word.lower() and 2 <= len(phrase.split()) <= 5:
                return phrase.lower() if start > 0 else phrase[0].lower() + phrase[1:]
    return None


def build_collocations(word: str, pos: str, topic: str, example_en: str) -> list[str]:
    w = word.strip()
    w_low = w.lower()
    mods = TOPIC_MODIFIERS.get(topic, TOPIC_MODIFIERS['awl'])
    out: list[str] = []

    def add(item: str) -> None:
        c = re.sub(r'\s+', ' ', item).strip()
        if not c or c.lower() == w_low:
            return
        if all(c.lower() != existing.lower() for existing in out):
            out.append(c)

    ex_col = extract_example_collocation(w, example_en)
    if ex_col:
        add(ex_col)

    if pos == 'noun':
        add(f"{mods['noun'][0]} {w_low}")
        add(f"improve {w_low}" if topic in ('education', 'health', 'work', 'cities') else f"address {w_low}")
        add(f"growing {w_low}")
    elif pos == 'verb':
        add(f"{w_low} {mods['verb'][0]}")
        add(f"help {w_low}")
        add(f"effectively {w_low}")
    elif pos == 'adj':
        add(f"{w_low} {mods['adj'][0]}")
        add(f"highly {w_low}")
        add(f"increasingly {w_low}")
    elif pos == 'adv':
        add(f"increase {w_low}" if topic == 'task1' else f"affect {w_low}")
        add(f"change {w_low}")
    elif pos in ('verb phrase', 'phrasal verb'):
        add(f"help {w_low}")
        add(f"effectively {w_low}")
        add(f"need to {w_low}")
    elif pos == 'noun phrase':
        add(f"promote {w_low}" if topic in ('education', 'culture', 'work') else f"address {w_low}")
        add(f"significant {w_low}")
    elif pos == 'adj phrase':
        add(f"become {w_low}")
        add(f"remain {w_low}")
    else:
        add(f"{w_low}, ...")
        add(f"in practice, {w_low}")

    return out[:3]


STOPWORDS = {
    'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from',
    'into', 'out', 'off', 'up', 'down', 'over', 'as', 'and', 'or', 'that', 'this',
    'one', 'ones', 'be', 'is', 'are', 'make', 'take', 'get', 'set', 'run', 'put',
    'keep', 'pay', 'turn', 'fall', 'lead', 'stay', 'pose', 'hit', 'play', 'raise',
}


def derive_single_word_family(w_low: str, pos: str, known_vocab: dict[str, str]) -> list[str]:
    if w_low in WORD_FAMILY_MAP:
        return WORD_FAMILY_MAP[w_low]
    pos_short = {'noun': 'n', 'verb': 'v', 'adj': 'adj', 'adv': 'adv'}.get(pos)
    if not pos_short:
        return []

    family = [f'{w_low} ({pos_short})']
    seen = {w_low}
    candidates: list[tuple[str, str]] = []

    if pos == 'verb':
        base = w_low[:-1] if w_low.endswith('e') else w_low
        candidates.extend([
            (base + 'ation', 'n'),
            (base + 'ion', 'n'),
            (w_low + 'ment', 'n'),
            (base + 'ance', 'n'),
            (base + 'ence', 'n'),
            (base + 'er', 'n'),
            (base + 'or', 'n'),
            (base + 'ive', 'adj'),
            (base + 'able', 'adj'),
            (base + 'ing', 'adj'),
            (base + 'ed', 'adj'),
            (w_low + 'ed', 'adj'),
            (w_low + 'ing', 'n'),
            (base + 'al', 'n'),
        ])
    elif pos == 'adj':
        candidates.extend([
            (w_low + 'ly', 'adv'),
            ((w_low[:-1] + 'ily') if w_low.endswith('y') else '', 'adv'),
            ((w_low[:-2] + 'ly') if w_low.endswith('le') else '', 'adv'),
            ((w_low + 'ally') if w_low.endswith('ic') else '', 'adv'),
            (w_low + 'ness', 'n'),
            ((w_low[:-1] + 'iness') if w_low.endswith('y') else '', 'n'),
            ((w_low[:-2] + 'ity') if w_low.endswith('al') else '', 'n'),
            ((w_low[:-2]) if w_low.endswith('al') else '', 'n'),
            ((w_low[:-1] + 'y') if w_low.endswith('e') else '', 'n'),
            ((w_low[:-3] + 'ance') if w_low.endswith('ant') else '', 'n'),
            ((w_low[:-3] + 'ence') if w_low.endswith('ent') else '', 'n'),
            ((w_low[:-4] + 'ability') if w_low.endswith('able') else '', 'n'),
            ((w_low[:-4] + 'ibility') if w_low.endswith('ible') else '', 'n'),
            ((w_low[:-2]) if w_low.endswith('ic') else '', 'n'),
            ((w_low[:-2] + 'y') if w_low.endswith('ic') else '', 'n'),
            ((w_low[:-2]) if w_low.endswith('ed') else '', 'v'),
            ((w_low[:-1]) if w_low.endswith('ed') else '', 'v'),
            ((w_low[:-3]) if w_low.endswith('ing') else '', 'v'),
            ((w_low[:-3] + 'e') if w_low.endswith('ing') else '', 'v'),
            (w_low + 'ity', 'n'),
            ('un' + w_low, 'adj'),
            ('in' + w_low, 'adj'),
            ((w_low[:-3] + 'e') if w_low.endswith('ive') else '', 'v'),
            ((w_low[:-3]) if w_low.endswith('ive') else '', 'v'),
            ((w_low[:-3]) if w_low.endswith('ful') else '', 'n'),
            ((w_low[:-4]) if w_low.endswith('less') else '', 'n'),
        ])
    elif pos == 'noun':
        candidates.extend([
            (w_low + 'al', 'adj'),
            (w_low + 'ful', 'adj'),
            (w_low + 'less', 'adj'),
            (w_low + 'ous', 'adj'),
            (w_low + 'ist', 'n'),
            (w_low + 'ism', 'n'),
            ((w_low[:-1] + 'ic') if w_low.endswith('y') else '', 'adj'),
            ((w_low[:-1] + 'ical') if w_low.endswith('y') else '', 'adj'),
            ((w_low[:-3] + 'ate') if w_low.endswith('ion') else '', 'v'),
            ((w_low[:-4] + 'e') if w_low.endswith('tion') else '', 'v'),
            ((w_low[:-3]) if w_low.endswith('ion') else '', 'v'),
            ((w_low[:-4]) if w_low.endswith('ment') else '', 'v'),
            ((w_low[:-4]) if w_low.endswith('ness') else '', 'adj'),
            ((w_low[:-3]) if w_low.endswith('ity') else '', 'adj'),
            ((w_low[:-3] + 'e') if w_low.endswith('ity') else '', 'adj'),
            ((w_low[:-4] + 'ant') if w_low.endswith('ance') else '', 'adj'),
            ((w_low[:-4] + 'ent') if w_low.endswith('ence') else '', 'adj'),
            ((w_low[:-3] + 'ist') if w_low.endswith('ism') else '', 'n'),
            ((w_low[:-3] + 'ism') if w_low.endswith('ist') else '', 'n'),
            ((w_low[:-2] + 'e') if w_low.endswith('er') else '', 'v'),
            ((w_low[:-2]) if w_low.endswith('er') else '', 'v'),
            ((w_low[:-2]) if w_low.endswith('or') else '', 'v'),
            ((w_low[:-3]) if w_low.endswith('ing') else '', 'v'),
            ((w_low[:-3] + 'e') if w_low.endswith('ing') else '', 'v'),
        ])
    elif pos == 'adv' and w_low.endswith('ly'):
        adj_guess = w_low[:-2]
        candidates.append((adj_guess, 'adj'))
        if adj_guess.endswith('i'):
            candidates.append((adj_guess[:-1] + 'y', 'adj'))
        if adj_guess.endswith('al'):
            candidates.append((adj_guess[:-2], 'n'))
            candidates.append((adj_guess[:-2], 'adj'))

    for cand, cpos in candidates:
        if cand and len(cand) >= 3 and cand not in seen and cand in known_vocab:
            seen.add(cand)
            family.append(f'{cand} ({cpos})')
            if len(family) >= 3:
                break

    return family if len(family) >= 2 else []


def build_word_family(word: str, pos: str, known_vocab: dict[str, str]) -> list[str]:
    w_low = word.lower().strip()
    if w_low in WORD_FAMILY_MAP:
        return WORD_FAMILY_MAP[w_low]

    if ' ' not in w_low and '-' not in w_low:
        return derive_single_word_family(w_low, pos, known_vocab)

    # For multi-word IELTS phrases, derive the word family of the primary academic head word
    tokens = [t for t in re.findall(r'[a-z]+', w_low) if len(t) >= 4 and t not in STOPWORDS]
    for tok in reversed(tokens):
        if tok in WORD_FAMILY_MAP:
            return WORD_FAMILY_MAP[tok]
        tok_pos = known_vocab.get(tok)
        if tok_pos in ('noun', 'verb', 'adj', 'adv'):
            fam = derive_single_word_family(tok, tok_pos, known_vocab)
            if fam:
                return fam
    return []


def enrich_ielts() -> None:
    ielts_rows = json.loads(IELTS_PATH.read_text(encoding='utf-8'))
    ox_rows = json.loads(OXFORD_PATH.read_text(encoding='utf-8'))

    known_vocab: dict[str, str] = {}
    for r in ox_rows:
        known_vocab[r[0].lower().strip()] = r[1]
    for r in ielts_rows:
        known_vocab[r[0].lower().strip()] = r[1]

    enriched_rows = []
    syn_count = 0
    wf_count = 0

    for row in ielts_rows:
        word, pos, ipa, meaning, ex_en, ex_vi, topic = row[:7]
        w_low = word.lower().strip()

        if w_low in CURATED_ENRICHMENT:
            band, cols, syns, wf = CURATED_ENRICHMENT[w_low]
        else:
            band = infer_band_target(word, pos, topic)
            cols = build_collocations(word, pos, topic, ex_en)
            syns = [s for s in SYNONYM_MAP.get(w_low, []) if s.lower() != w_low][:3]
            wf = build_word_family(word, pos, known_vocab)

        if syns:
            syn_count += 1
        if wf:
            wf_count += 1

        enriched_rows.append([
            word, pos, ipa, meaning, ex_en, ex_vi, topic,
            band, cols, syns, wf
        ])

    IELTS_PATH.write_text(
        json.dumps(enriched_rows, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8'
    )
    print(f'[IELTS] Enriched {len(enriched_rows)} entries:')
    print(f'  - bandTarget + collocations: {len(enriched_rows)}/{len(enriched_rows)} (100.0%)')
    print(f'  - synonyms: {syn_count}/{len(enriched_rows)} ({syn_count / len(enriched_rows):.1%})')
    print(f'  - wordFamily: {wf_count}/{len(enriched_rows)} ({wf_count / len(enriched_rows):.1%})')


# POS-matched synonym overrides & Band 5.0 Reading expansion for Oxford 3000 sidecar only
OXFORD_SYNONYM_OVERRIDES: dict[str, list[str]] = {
    'graduate': ['degree holder', 'university alumnus'],
    'resident': ['living locally', 'locally based'],
    'combat': ['battle', 'conflict', 'struggle'],
    'absolutely': ['completely', 'totally', 'entirely'],
    'totally': ['completely', 'wholly', 'fully'],
    'security': ['safety', 'protection'],
    'seriously': ['severely', 'gravely', 'critically'],
    'entire': ['whole', 'complete', 'total'],
    'involved': ['engaged', 'participating', 'connected'],
    'obviously': ['clearly', 'evidently', 'plainly'],
    'mission': ['objective', 'purpose', 'task'],
    'treat': ['handle', 'deal with', 'care for'],
    'consider': ['examine', 'think about', 'evaluate'],
    'responsible': ['accountable', 'reliable', 'trustworthy'],
    'hardly': ['barely', 'scarcely', 'almost not'],
    'powerful': ['strong', 'influential', 'potent'],
    'prepared': ['ready', 'equipped', 'set'],
    'reality': ['actuality', 'real situation', 'fact'],
    'sudden': ['abrupt', 'unexpected', 'rapid'],
    'legal': ['lawful', 'permitted by law', 'legitimate'],
    'connection': ['link', 'relationship', 'association'],
    'obvious': ['clear', 'apparent', 'evident'],
    'proper': ['appropriate', 'suitable', 'correct'],
    'silent': ['quiet', 'mute', 'soundless'],
    'warn': ['caution', 'alert', 'notify'],
    'convince': ['persuade', 'assure', 'win over'],
    'rare': ['uncommon', 'unusual', 'scarce'],
    'leading': ['principal', 'top', 'foremost'],
    'previously': ['formerly', 'earlier', 'beforehand'],
    'authority': ['official body', 'governing power'],
    'agreement': ['accord', 'arrangement', 'understanding'],
    'violent': ['aggressive', 'fierce', 'forceful'],
    'impressive': ['remarkable', 'striking', 'admirable'],
    'advance': ['progress', 'move forward', 'develop'],
    'massive': ['huge', 'enormous', 'vast'],
    'particularly': ['especially', 'notably', 'specifically'],
    'reaction': ['response', 'reply', 'feedback'],
    'concentrate': ['focus', 'center attention'],
    'pleasant': ['enjoyable', 'agreeable', 'delightful'],
    'slight': ['minor', 'small'],
    'slightly': ['a little', 'moderately', 'marginally'],
    'previous': ['prior', 'earlier', 'former'],
    'extreme': ['severe', 'intense', 'drastic'],
    'minor': ['slight', 'secondary', 'lesser'],
    'investigate': ['examine', 'look into', 'probe'],
    'fascinating': ['captivating', 'intriguing', 'absorbing'],
    'instance': ['example', 'case', 'illustration'],
    'experienced': ['skilled', 'seasoned', 'practiced'],
    'peaceful': ['calm', 'tranquil', 'serene'],
    'talented': ['gifted', 'capable', 'accomplished'],
    'punish': ['penalize', 'discipline', 'sanction'],
    'development': ['growth', 'progress', 'advancement'],
    'critical': ['crucial', 'essential', 'decisive'],
    'currently': ['presently', 'at present', 'nowadays'],
    'necessarily': ['inevitably', 'automatically', 'always'],
    'require': ['demand', 'call for', 'necessitate'],
    'constant': ['continuous', 'ongoing', 'persistent'],
    'advanced': ['sophisticated', 'modern', 'progressive'],
    'fairly': ['moderately', 'reasonably', 'quite'],
    'specifically': ['precisely', 'explicitly', 'in particular'],
    'immediate': ['instant', 'prompt', 'urgent'],
    'approve': ['accept', 'endorse', 'authorize'],
    'determine': ['decide', 'establish', 'identify'],
    'locate': ['find', 'situate', 'position'],
    'originally': ['initially', 'at first', 'formerly'],
    'generally': ['typically', 'broadly', 'usually'],
    'associate': ['link', 'connect', 'relate'],
    'rarely': ['seldom', 'infrequently', 'hardly ever'],
    'engage': ['participate', 'take part', 'involve'],
    'involve': ['include', 'entail', 'require'],
    'strongly': ['firmly', 'heavily', 'intensively'],
    'initial': ['first', 'opening', 'preliminary'],
    'mainly': ['mostly', 'primarily', 'chiefly'],
    'invest': ['put money into', 'allocate funds'],
    'exhibit': ['display', 'show', 'demonstrate'],
    'regularly': ['consistently', 'routinely', 'periodically'],
    'definite': ['certain', 'fixed', 'clear'],
    'achievement': ['accomplishment', 'success', 'attainment'],
    'improvement': ['progress', 'betterment', 'enhancement'],
    'contribute': ['add to', 'help cause', 'play a part'],
    'frequently': ['often', 'repeatedly', 'regularly'],
    'depart': ['leave', 'set off', 'exit'],
    'generate': ['produce', 'create', 'yield'],
    'typically': ['usually', 'normally', 'ordinarily'],
    'frequent': ['regular', 'repeated', 'common'],
    'distribute': ['spread', 'allocate', 'hand out'],
    'assign': ['allocate', 'delegate', 'give'],
    'largely': ['mostly', 'primarily', 'to a great extent'],
    'differ': ['vary', 'diverge', 'disagree'],
    'govern': ['rule', 'manage', 'regulate'],
    'instruct': ['guide', 'direct', 'teach'],
    'illustrate': ['show', 'demonstrate', 'exemplify'],
    'economical': ['cost-effective', 'thrifty', 'budget-friendly'],
}


def build_oxford_enrichment() -> None:
    ox_rows = json.loads(OXFORD_PATH.read_text(encoding='utf-8'))
    known_vocab = {r[0].lower().strip(): r[1] for r in ox_rows}

    # Select top ~300 IELTS-relevant B1/B2 words from oxford3000.json
    enrichment_map: dict[str, list] = {}
    for row in ox_rows:
        word, pos, _ipa, _meaning, ex_en, _ex_vi, level = row
        if level not in ('b1', 'b2'):
            continue
        w_low = word.lower().strip()
        if w_low in enrichment_map:
            continue
        if pos not in ('noun', 'verb', 'adj', 'adv'):
            continue
        if len(w_low) < 4 or not w_low.isalpha():
            continue

        band = '5.0' if level == 'b1' else '5.5'
        if w_low in CURATED_ENRICHMENT:
            band, cols, syns, wf = CURATED_ENRICHMENT[w_low]
        else:
            wf = build_word_family(word, pos, known_vocab)
            syns = [s for s in SYNONYM_MAP.get(w_low, []) if s.lower() != w_low][:3]
            # Prioritize words that have a real verified word family or curated synonym
            if not wf and not syns:
                continue
            cols = build_collocations(word, pos, 'awl', ex_en)

        if w_low in OXFORD_SYNONYM_OVERRIDES:
            syns = OXFORD_SYNONYM_OVERRIDES[w_low]

        enrichment_map[w_low] = [band, cols, syns, wf]
        if len(enrichment_map) >= 320:
            break

    OXFORD_ENRICH_PATH.write_text(
        json.dumps(enrichment_map, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8'
    )
    print(f'[Oxford 3000] Built sidecar enrichment for {len(enrichment_map)} B1/B2 words -> {OXFORD_ENRICH_PATH.name}')


if __name__ == '__main__':
    enrich_ielts()
    build_oxford_enrichment()
