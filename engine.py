"""Label-blind control loop over frozen MiniLM features and exact token counts.

No answer or gold supporting fact is accepted by plan(). Sentence embeddings and
Qwen-tokenizer prefix counts were computed once; all policy decisions below run
again on every request. Python standard library only.
"""
from __future__ import annotations
import math
import re

LEVELS = (.4, .6, .8, 1.)
RULES = dict(short_context_tokens=1202, high_spread=4, medium_spread=3,
             top_k_spread=6, salient_k=12, salient_mass_min=.85,
             candidate_doc_relative_score=.85)
METHODS = ("verified", "adaptive", "fixed60", "fixed80", "full", "manual")


def contains(text, atom):
    return bool(re.search(r'(?<!\w)' + re.escape(atom) + r'(?!\w)', text, re.I))


def anchors(question, original):
    excluded = {'What','Which','Who','Where','When','How','Why','Are','Is','Was',
                'Were','Did','Do','Does','The','In','Of','And'}
    words = re.findall(r"\b[A-Z][A-Za-z0-9'’-]*\b|\b\d+(?:\.\d+)?\b", question)
    return sorted({x.lower() for x in words if x not in excluded and contains(original, x)})


def render(case, selected):
    selected = set(selected)
    blocks = []
    for di, title in enumerate(case['titles']):
        kept = [f"[{u['sentence_id']}] {u['text']}" for i, u in enumerate(case['units'])
                if i in selected and u['passage_id'] == di]
        if kept:
            blocks.append(title + '\n' + '\n'.join(kept))
    return '\n\n'.join(blocks)


def observe(case):
    ranking = case['ranking']
    comparison = bool(re.search(r'\b(both|same|older|younger|earlier|later|first|more|less|longer|higher|taller)\b', case['question'], re.I))
    return dict(full_tokens=case['prefix_tokens'][-1], sentence_count=len(ranking),
                passage_count=len(case['titles']),
                spread=len({case['units'][i]['passage_id'] for i in ranking[:6]}),
                comparison_cue=comparison,
                anchors=anchors(case['question'], render(case, range(len(ranking)))))


def controller(observation):
    o = observation
    checks = [
        dict(rule=1, condition=f"L ≤ 1,202 tokens ({o['full_tokens']:,} ≤ 1,202)", matched=o['full_tokens'] <= 1202, level=.8),
        dict(rule=2, condition=f"D ≥ 4 passages (D = {o['spread']})", matched=o['spread'] >= 4, level=.8),
        dict(rule=3, condition=f"D ≥ 3 OR comparison cue ({str(o['comparison_cue']).lower()})", matched=o['spread'] >= 3 or o['comparison_cue'], level=.6),
        dict(rule=4, condition="Otherwise: long context with concentrated relevance", matched=True, level=.4)]
    winner = next(c for c in checks if c['matched'])
    for c in checks:
        c['evaluated'] = c['rule'] <= winner['rule']
        c['chosen'] = c['rule'] == winner['rule']
    return winner['level'], checks


def select(case, level):
    if level == 1.:
        k = len(case['ranking'])
    else:
        budget = math.floor(case['prefix_tokens'][-1] * level)
        k = 0
        for next_k in range(1, len(case['prefix_tokens'])):
            if case['prefix_tokens'][next_k] > budget:
                break
            k = next_k
    return dict(level=level, budget=math.floor(case['prefix_tokens'][-1]*level),
                tokens=case['prefix_tokens'][k], selected=sorted(case['ranking'][:k]),
                sentence_count=k, stopped_before=case['ranking'][k] if k < len(case['ranking']) else None,
                context=render(case, case['ranking'][:k]))


def verify(case, selection, observation):
    selected = set(selection['selected'])
    text = selection['context']
    ranking = case['ranking']
    units = case['units']
    missing_anchors = [a for a in observation['anchors'] if not contains(text,a)]
    salient = ranking[:12]
    total = sum(max(0.,units[i]['score']) for i in salient)
    mass = sum(max(0.,units[i]['score']) for i in salient if i in selected)
    ratio = mass/total if total > 0 else 0.
    best = {}
    for i in ranking:
        best.setdefault(units[i]['passage_id'],i)
    top_score = max(0., units[ranking[0]]['score']) if ranking else 0.
    candidates = [(d,i) for d,i in list(best.items())[:3] if units[i]['score'] >= .85*top_score]
    missing_passages = [case['titles'][d] for d,i in candidates if i not in selected]
    quantitative = observation['comparison_cue'] or bool(re.search(r'\b(year|date|when|how many|how much|age|number|born|died)\b',case['question'],re.I))
    numeric = set()
    if quantitative:
        for _, i in list(best.items())[:2]:
            numeric.update(re.findall(r'\b\d+(?:\.\d+)?\b',units[i]['text']))
    missing_numbers = sorted(a for a in numeric if not contains(text,a))
    checks = [
        dict(key='anchors', name='Question anchors', passed=not missing_anchors, value=f"{len(observation['anchors'])-len(missing_anchors)}/{len(observation['anchors'])}", detail='Missing: '+', '.join(missing_anchors) if missing_anchors else 'All required word/number atoms are present.'),
        dict(key='mass', name='Salient score mass', passed=ratio>=.85, value=f'{ratio:.1%} / 85%', detail='Positive score mass retained among the top 12 ranked sentences.'),
        dict(key='passages', name='Candidate passages', passed=not missing_passages, value=f'{len(candidates)-len(missing_passages)}/{len(candidates)}', detail='Missing strongest sentence: '+', '.join(missing_passages) if missing_passages else 'Strongest sentence of each inferred candidate passage is retained.'),
        dict(key='numbers', name='Salient numbers', passed=not missing_numbers, value='N/A' if not quantitative else f'{len(numeric)-len(missing_numbers)}/{len(numeric)}', detail='Missing: '+', '.join(missing_numbers) if missing_numbers else ('Retrieved numeric cues are present.' if quantitative else 'No numeric / temporal / comparison cue.'))]
    full = len(selected) == len(units)
    passed = bool(selected) and all(c['passed'] for c in checks)
    return dict(checks=checks, passed=passed or full, coverage_passed=passed,
                fallback=full, mass=ratio, missing_anchors=missing_anchors,
                missing_passages=missing_passages, missing_numbers=missing_numbers,
                empty=not selected,
                decision='Full-context fallback: stop' if full else ('PASS: use this context' if passed else 'RECONSIDER: increase retention'))


def plan(case, method='verified', manual_level=.4):
    if method not in METHODS:
        raise ValueError('Unknown method.')
    observation = observe(case)
    initial, rules = controller(observation)
    if method=='full': initial=1.
    elif method.startswith('fixed'): initial=int(method[5:])/100
    elif method=='manual':
        if manual_level not in LEVELS: raise ValueError('Manual level must be 40, 60, 80, or 100%.')
        initial=manual_level
    levels = [r for r in LEVELS if r>=initial] if method=='verified' else [initial]
    rounds=[]
    for level in levels:
        selection=select(case,level)
        check=verify(case,selection,observation)
        rounds.append(dict(selection=selection,verification=check))
        if method!='verified' or check['passed']: break
    final=rounds[-1]['selection']
    return dict(id=case['id'],question=case['question'],method=method,
                observation=observation,rules=rules,initial_level=initial,
                final_level=final['level'],rounds=rounds,context=final['context'],
                savings=1-final['tokens']/observation['full_tokens'],
                feature_mode='Frozen MiniLM vectors / exact Qwen tokenizer counts; rules executed now')
