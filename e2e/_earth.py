import time

DAY = 86_400_000
now = int(time.time() * 1000)
def c(id, name, pL, prereqs=(), review=None, summary='', quote=''):
    return {'id': id, 'name': name, 'type': 'concept', 'summary': summary or f'{name} in one line.', 'quote': quote, 'prereqs': list(prereqs), 'pL': pL, 'attempts': 2 if pL > 0.1 else 0, 'misses': 0, 'review': review}
goal = {'id': 'g1', 'objective': 'Understand attention', 'title': 'Attention', 'source': '', 'createdAt': now - 30 * DAY, 'log': [
    {'conceptId': 'qkv', 'env': 'code', 'score': 90, 'at': now - 20 * DAY, 'ms': 1, 'mode': 'learn'},
    {'conceptId': 'softmax', 'env': 'code', 'score': 95, 'at': now - 20 * DAY, 'ms': 1, 'mode': 'learn'}],
  'concepts': [
    c('qkv', 'Queries, keys, values', 0.97, review={'ease': 2.5, 'reps': 2, 'interval': 6, 'due': now + 3 * DAY}, quote='Each token emits a query, a key and a value.'),
    c('softmax', 'Softmax weights', 0.97, ['qkv'], review={'ease': 2.5, 'reps': 2, 'interval': 6, 'due': now - 2 * DAY}),
    c('scale', 'Scaling by root d', 0.85, ['softmax'], quote='Dividing by the square root of the key size keeps gradients healthy.'),
    c('heads', 'Multi-head attention', 0.55, ['scale']),
    c('mask', 'Causal masking', 0.28, ['heads']),
    c('kv', 'KV cache', 0.1, ['mask'])]}
post = {'id': 'r1', 'kind': 'reading', 'objective': 'https://blog.example/memory', 'title': 'Agent memory', 'source': 'x', 'concepts': [], 'log': [], 'createdAt': now - DAY,
  'reading': {'url': 'https://blog.example/memory', 'ideas': [
    {'name': 'Write vs forget', 'takeaway': 'The model learns what to keep and what to drop.', 'excerpt': 'The model learns what to write and what to forget.', 'gloss': '',
     'predict': {'setup': 'A memory agent keeps a running state.', 'ask': 'What decides what it keeps?', 'options': ['A learned policy', 'A fixed window'], 'answer': 0},
     'recall': {'setup': 'Same agent, a long task.', 'ask': 'What does it learn besides writing?', 'options': ['Forgetting', 'Compression ratios'], 'answer': 0}},
    {'name': 'Running state', 'takeaway': 't', 'excerpt': 'e', 'gloss': '', 'predict': {'ask': 'q', 'options': ['x', 'y'], 'answer': 0}, 'recall': {'ask': 'q', 'options': ['x', 'y'], 'answer': 0}}],
  'flow': [], 'highlights': [], 'glosses': {}, 'status': 'read', 'goalId': None}}
data = {'tracks': [goal, post], 'deleted': [], 'prefs': {'at': 0}, 'sync': {'version': 0, 'username': None}}
