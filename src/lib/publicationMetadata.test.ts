import { describe, expect, it } from 'vitest';
import type { CollectionEntry } from 'astro:content';
import {
  hasPublicationDetail,
  publicationDateLabel,
  publicationHref,
  publicationLinks,
  publicationSearchText,
} from './publicationMetadata';

type Data = CollectionEntry<'publications'>['data'];

const paper = {
  title: 'A unified framework for quantitative splicing and transcript prediction',
  authors: 'Kishore Jaganathan*†, Kuan-Hao Chao',
  venue: 'Illumina preprint',
  date: new Date('2026-10-08'),
  dateBasis: 'announcement',
  summary: 'SpliceAI2 predicts quantitative splice-site, junction, and transcript usage.',
  pdf: 'https://assets.illumina.com/SpliceAI2.pdf',
  code: 'https://github.com/Illumina/SpliceAI2',
  docs: 'https://github.com/Illumina/SpliceAI2#installation',
  models: 'https://huggingface.co/illumina-ai/SpliceAI2',
  data: 'https://huggingface.co/datasets/illumina-ai/SpliceAI2-data',
  news: 'https://www.illumina.com/science/genomics-research/articles/spliceai2.html',
} as unknown as Data;

describe('publication destinations', () => {
  it('keeps existing publication titles linked to their local detail pages', () => {
    const entry = { id: '2024-08-splam', data: paper };
    expect(publicationHref(entry)).toBe('/publications/splam/');
    expect(hasPublicationDetail(entry.data)).toBe(true);
  });

  it('links external-only records directly to their manuscript without generating a detail page', () => {
    const entry = {
      id: '2026-10-spliceai2',
      data: { ...paper, externalUrl: paper.pdf },
    };
    expect(publicationHref(entry)).toBe(paper.pdf);
    expect(hasPublicationDetail(entry.data)).toBe(false);
  });

  it('honors the explicit external destination even when another source URL is present', () => {
    const entry = {
      id: '2026-10-spliceai2',
      data: { ...paper, externalUrl: paper.pdf, doi: 'https://doi.org/10.1234/paper' },
    };
    expect(publicationHref(entry)).toBe(paper.pdf);
  });

  it('omits only external-only records from the detail-page route set', () => {
    const entries = [
      { id: '2024-08-splam', data: paper },
      { id: '2026-10-spliceai2', data: { ...paper, externalUrl: paper.pdf } },
    ];
    expect(
      entries.filter((entry) => hasPublicationDetail(entry.data)).map((entry) => entry.id)
    ).toEqual(['2024-08-splam']);
  });
});

describe('publication resources and search', () => {
  it('distinguishes model weights from precomputed predictions', () => {
    const links = publicationLinks(paper);
    expect(links.map((link) => link.label)).toEqual([
      'PDF',
      'Code',
      'Docs',
      'Models',
      'News',
      'Data',
    ]);
    expect(links.find((link) => link.label === 'Models')?.href).toBe(paper.models);
    expect(links.find((link) => link.label === 'Data')?.href).toBe(paper.data);
    expect(links.every((link) => link.href)).toBe(true);
    expect(new Set(links.map((link) => link.key)).size).toBe(links.length);
  });

  it('keeps existing links and adds no Models chip when it is absent', () => {
    const links = publicationLinks({
      ...paper,
      models: undefined,
      doi: 'https://doi.org/10.1234/paper',
    });
    expect(links[0]).toMatchObject({ label: 'DOI', href: 'https://doi.org/10.1234/paper' });
    expect(links.some((link) => link.label === 'Models')).toBe(false);
  });

  it('still labels known preprint servers correctly', () => {
    const links = publicationLinks({ ...paper, preprint: 'https://arxiv.org/abs/1706.03762' });
    expect(links.find((link) => link.key === 'preprint')?.label).toBe('arXiv');
  });

  it('finds a model name absent from the formal title', () => {
    expect(paper.title.toLowerCase()).not.toContain('spliceai2');
    expect(publicationSearchText(paper)).toContain('spliceai2');
    expect(publicationSearchText(paper)).toContain('kuan-hao chao');
    expect(publicationSearchText(paper)).toContain('illumina preprint');
  });

  it('works for an existing entry without a summary', () => {
    expect(publicationSearchText({ ...paper, summary: undefined })).not.toContain('undefined');
  });
});

describe('publication date label', () => {
  it('labels a launch date as an announcement', () => {
    expect(publicationDateLabel(paper)).toBe('Announced Oct 8, 2026');
  });

  it('displays an exact date for the published version', () => {
    const published = { ...paper, dateBasis: 'publication' as const };
    expect(publicationDateLabel(published)).toBe('Oct 8, 2026');
  });

  it('displays the year when that is the verified precision', () => {
    const published = { ...paper, dateBasis: 'publication' as const, datePrecision: 'year' as const };
    expect(publicationDateLabel(published)).toBe('2026');
  });
});
