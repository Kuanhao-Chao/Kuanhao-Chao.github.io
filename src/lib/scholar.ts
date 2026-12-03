export interface ReferenceItem {
  text: string;
  doi?: string;
  url?: string;
}

export interface ScholarMeta {
  title: string;
  authors: string[];
  publicationDate: string;
  onlineDate?: string;
  language?: string;
  abstractHtmlUrl?: string;
  pdfUrl?: string;
  keywords?: string;
  technicalReportInstitution?: string;
  technicalReportNumber?: string;
  references?: string[];
}

export function referenceUrl(ref: ReferenceItem) {
  return ref.doi ?? ref.url;
}

export function referenceLabel(ref: ReferenceItem) {
  if (ref.doi) return ref.doi.replace(/^https?:\/\/doi\.org\//i, 'doi:');
  return ref.url;
}

export function citationReference(ref: ReferenceItem) {
  const locator = referenceLabel(ref);
  return locator ? `${ref.text} ${locator}` : ref.text;
}

export function referenceLd(ref: ReferenceItem) {
  const url = referenceUrl(ref);
  return {
    '@type': 'CreativeWork',
    name: citationReference(ref),
    ...(ref.doi ? { sameAs: ref.doi } : {}),
    ...(url ? { url } : {}),
  };
}

export function makeScholarMeta({
  date,
  onlineDate,
  language = 'en',
  keywords,
  references,
  ...fields
}: Omit<ScholarMeta, 'publicationDate' | 'onlineDate' | 'keywords' | 'references'> & {
  date: Date | string;
  onlineDate?: Date | string;
  keywords?: string[];
  references?: ReferenceItem[];
}): ScholarMeta {
  const formatDate = (value: Date | string) =>
    (value instanceof Date ? value.toISOString().slice(0, 10) : value).replaceAll('-', '/');
  return {
    ...fields,
    language,
    publicationDate: formatDate(date),
    ...(onlineDate ? { onlineDate: formatDate(onlineDate) } : {}),
    ...(keywords?.length ? { keywords: keywords.join('; ') } : {}),
    references: references?.map(citationReference),
  };
}
