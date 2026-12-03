---
title: 'Predicting dynamic expression patterns in budding yeast with a fungal DNA language model'
authors: 'Kuan-Hao Chao*, Majed Mohamed Magzoub, Emily Stoops, Sean Hackett, Johannes Linder*, David R Kelley*'
venue: 'eLife'
date: 2026-09-15
type: preprint
status: preprint
doi: 'https://doi.org/10.7554/eLife.112217.1'
preprint: 'https://doi.org/10.1101/2025.09.19.677475'
relatedPosts: [ 'shorkie' ]
code: 'https://github.com/calico/shorkie-paper'
docs: 'https://khchao.com/shorkie/'
lab: 'https://khchao.com/shorkie-lab/'
data: 'https://khchao.com/shorkie/content/data_resources.html'
slides: 'https://storage.googleapis.com/storage.khchao.com/slides/ProbGen2026_0325.pdf'
video: 'https://youtu.be/MvpYQYQvZ0U'
advisors: [ 'David R. Kelley', 'Johannes Linder' ]
featured: true
selectedOrder: 1
bibtex: |
  @article{chao2026shorkie,
    title   = {Predicting dynamic expression patterns in budding yeast with a fungal DNA language model},
    author  = {Chao, Kuan-Hao and Magzoub, Majed Mohamed and Stoops, Emily and Hackett, Sean and
               Linder, Johannes and Kelley, David R},
    journal = {eLife},
    year    = {2026},
    doi     = {10.7554/eLife.112217.1}
  }
updated: 2026-12-02
abstract: >-
  Predicting gene expression from DNA sequence remains challenging due to complex regulatory codes. We introduce
  a masked DNA language model pretrained on 165 fungal genomes closely related to budding yeast that captures
  conserved regulatory grammar. Fine-tuning the LM on yeast RNA-seq data—including high-resolution
  transcriptional regulator induction time courses generated in this study—yielded Shorkie, a model that
  substantially improves gene expression prediction compared to baselines trained without self-supervision.
  Shorkie identified canonical transcription factor (TF) binding motifs and tracked their usage across induction
  experiments. Furthermore, Shorkie accurately predicted variant effects, outperforming leading
  sequence-to-expression models in cis-eQTL classification and achieving high concordance with massively
  parallel reporter assays. Interpretability analyses revealed Shorkie’s ability to resolve promoter dynamics,
  splicing signals, and temporal changes in regulatory motif usage. This framework demonstrates that
  evolutionary-scale pretraining combined with transfer learning substantially improves our ability to decode
  gene regulation from sequence, providing insights into noncoding variants and regulatory networks.
scholar:
  abstractSource: https://elifesciences.org/reviewed-preprints/112217v1
  license: https://creativecommons.org/licenses/by/4.0/
---
