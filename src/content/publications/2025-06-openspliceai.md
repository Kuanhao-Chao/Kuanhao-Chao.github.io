---
title: 'OpenSpliceAI provides an efficient modular implementation of SpliceAI enabling easy retraining across
  nonhuman species'
authors: 'Kuan-Hao Chao*†, Alan Mao†, Anqi Liu, Steven L. Salzberg*, Mihaela Pertea*'
venue: 'eLife'
date: 2025-10-30
type: journal
status: published
doi: 'https://doi.org/10.7554/eLife.107454.3'
relatedPosts: [ 'openspliceai' ]
code: 'https://github.com/Kuanhao-Chao/openspliceai'
docs: 'https://khchao.com/OpenSpliceAI/'
slides: 'https://storage.googleapis.com/storage.khchao.com/slides/JHU_joint_lab_meeting_2024.pdf'
poster: 'https://storage.googleapis.com/storage.khchao.com/poster/BDS_OpenSpliceAI.pdf'
advisors: [ 'Steven L. Salzberg', 'Mihaela Pertea' ]
featured: true
selectedOrder: 2
bibtex: |
  @article{chao2025openspliceai,
    title   = {OpenSpliceAI provides an efficient modular implementation of SpliceAI enabling easy retraining across nonhuman species},
    author  = {Chao, Kuan-Hao and Mao, Alan and Liu, Anqi and Salzberg, Steven L and
               Pertea, Mihaela},
    journal = {eLife},
    year    = {2025},
    volume  = {14},
    pages   = {RP107454},
    doi     = {10.7554/eLife.107454.3}
  }
updated: 2026-12-02
volume: "14"
pages: RP107454
abstract: >-
  The SpliceAI deep learning system is currently one of the most accurate methods for identifying splicing
  signals directly from DNA sequences. However, its utility is limited by its reliance on older software
  frameworks and human-centric training data. Here, we introduce OpenSpliceAI, a trainable, open-source version
  of SpliceAI implemented in PyTorch to address these challenges. OpenSpliceAI supports both training from
  scratch and transfer learning, enabling seamless retraining on species-specific datasets and mitigating
  human-centric biases. Our experiments show that it achieves faster processing speeds and lower memory usage
  than the original SpliceAI code, allowing large-scale analyses of extensive genomic regions on a single GPU.
  Additionally, OpenSpliceAI’s flexible architecture makes for easier integration with established machine
  learning ecosystems, simplifying the development of custom splicing models for different species and
  applications. We demonstrate that OpenSpliceAI’s output is highly concordant with SpliceAI. In silico
  mutagenesis analyses confirm that both models rely on similar sequence features, and calibration experiments
  demonstrate similar score probability estimates.
scholar:
  abstractSource: https://elifesciences.org/articles/107454#abstract
  license: https://creativecommons.org/licenses/by/4.0/
---
