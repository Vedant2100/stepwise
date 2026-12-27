// Figures for the featured repository packs, whose repositories carry no
// pictures of their own (a repository's own images reach the brief through
// server/pack.js). Each RIE assignment gets a diagram of the architecture it
// builds, drawn at the size its tests use. NeetCode gets a figure only where
// every solution in a section shares the mechanism it shows: Binary Search.
// Other sections get none rather than a picture that is wrong for some
// problems in them.
const FIGURES = {
  'vedant2100/research-implementation-engine': {
    id: {
      'scripts/assignments/vit.py': ['ViT: the image becomes patch tokens plus a CLS token; the head classifies the CLS output', 'rie/rie-vit.svg'],
      'scripts/assignments/nanogpt.py': ['A decoder-only LM and its causal mask: each position attends to itself and earlier tokens', 'rie/rie-gpt.svg'],
      'scripts/assignments/llama.py': ['A LLaMA-style block: RMSNorm before attention and the SwiGLU MLP, RoPE, grouped-query heads', 'rie/rie-llama.svg'],
      'scripts/assignments/moe.py': ['A sparse MoE layer: the router picks the top 2 of 4 experts per token, plus the load-balancing loss', 'rie/rie-moe.svg'],
      'scripts/assignments/mamba.py': ['A Mamba block: causal conv and a selective state-space scan, gated by a SiLU branch', 'rie/rie-mamba.svg'],
      'scripts/assignments/samba.py': ['SAMBA: Mamba layers alternate with sliding-window attention layers', 'rie/rie-samba.svg'],
      'scripts/assignments/dpo.py': ['DPO: one margin per preference pair from policy and frozen reference log-probabilities', 'rie/rie-dpo.svg'],
    },
  },
  'neetcode-gh/leetcode': {
    section: {
      'Binary Search': ['The binary search pattern: each check at the middle discards half of what remains', 'neetcode/binary-search.svg'],
    },
  },
}

export function packFigure(source, x) {
  const set = FIGURES[`${source?.owner}/${source?.repo}`.toLowerCase()]
  const f = set?.id?.[x?.id] ?? set?.section?.[x?.section]
  return f ? `![${f[0]}](/figures/${f[1]})` : ''
}
