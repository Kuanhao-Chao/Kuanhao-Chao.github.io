---
title: 'A feature extraction free approach for protein interactome inference from co-elution data'
authors: 'Yu-Hsin Chen†, Kuan-Hao Chao†, Jin Yung Wong, Chien-Fu Liu, Jun-Yi Leu*, Huai-Kuang Tsai*'
venue: 'Briefings in Bioinformatics'
date: 2023-06-16
type: journal
status: published
doi: 'https://doi.org/10.1093/bib/bbad229'
advisors: [ 'Huai-Kuang Tsai', 'Jun-Yi Leu' ]
featured: true
selectedOrder: 8
bibtex: |
  @article{chen2023spiffed,
    title   = {A feature extraction free approach for protein interactome inference from co-elution data},
    author  = {Chen, Yu-Hsin and Chao, Kuan-Hao and Wong, Jin Yung and Liu, Chien-Fu and
               Leu, Jun-Yi and Tsai, Huai-Kuang},
    journal = {Briefings in Bioinformatics},
    year    = {2023},
    volume  = {24},
    number  = {4},
    pages   = {bbad229},
    doi     = {10.1093/bib/bbad229}
  }
updated: 2026-12-02
volume: "24"
issue: "4"
pages: bbad229
abstract: >-
  Protein complexes are key functional units in cellular processes. High-throughput techniques, such as
  co-fractionation coupled with mass spectrometry (CF-MS), have advanced protein complex studies by enabling
  global interactome inference. However, dealing with complex fractionation characteristics to define true
  interactions is not a simple task, since CF-MS is prone to false positives due to the co-elution of
  non-interacting proteins by chance. Several computational methods have been designed to analyze CF-MS data and
  construct probabilistic protein–protein interaction (PPI) networks. Current methods usually first infer PPIs
  based on handcrafted CF-MS features, and then use clustering algorithms to form potential protein complexes.
  While powerful, these methods suffer from the potential bias of handcrafted features and severely imbalanced
  data distribution. However, the handcrafted features based on domain knowledge might introduce bias, and
  current methods also tend to overfit due to the severely imbalanced PPI data. To address these issues, we
  present a balanced end-to-end learning architecture, Software for Prediction of Interactome with
  Feature-extraction Free Elution Data (SPIFFED), to integrate feature representation from raw CF-MS data and
  interactome prediction by convolutional neural network. SPIFFED outperforms the state-of-the-art methods in
  predicting PPIs under the conventional imbalanced training. When trained with balanced data, SPIFFED had
  greatly improved sensitivity for true PPIs. Moreover, the ensemble SPIFFED model provides different voting
  schemes to integrate predicted PPIs from multiple CF-MS data. Using the clustering software (i.e. ClusterONE),
  SPIFFED allows users to infer high-confidence protein complexes depending on the CF-MS experimental designs.
  The source code of SPIFFED is freely available at: https://github.com/bio-it-station/SPIFFED.
scholar:
  abstractSource: https://doi.org/10.1093/bib/bbad229
  license: https://academic.oup.com/pages/self_archiving_policy_b#abstract
---
