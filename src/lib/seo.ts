// Shared SEO helpers: page titles and the JSON-LD entities that several pages reference.

export const SITE = 'https://traviteja.com';
export const PERSON_ID = `${SITE}/#person`;
export const WEBSITE_ID = `${SITE}/#website`;
export const BLOG_ID = `${SITE}/blog/#blog`;

/** Google shows roughly 60 characters of a title in search results. */
export const MAX_TITLE = 60;

/**
 * Appends the first suffix that keeps the title within MAX_TITLE characters,
 * or returns the title alone when no suffix fits.
 */
export function pageTitle(title: string, suffixes: string[] = [' — Raviteja']): string {
  for (const suffix of suffixes) {
    if ((title + suffix).length <= MAX_TITLE) return title + suffix;
  }
  return title;
}

/** Short reference to the site author, for author/publisher fields. */
export const personRef = {
  '@type': 'Person',
  '@id': PERSON_ID,
  name: 'Raviteja Tholupunoori',
  url: `${SITE}/`,
};

/** Short reference to the website, for isPartOf fields. */
export const websiteRef = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  name: 'Raviteja Tholupunoori',
  url: `${SITE}/`,
};

/** Full Person entity: emitted on the home page and as the About page's main entity. */
export const person = {
  '@type': 'Person',
  '@id': PERSON_ID,
  name: 'Raviteja Tholupunoori',
  alternateName: 'Ravi Teja Tholupunoori',
  url: `${SITE}/`,
  image: `${SITE}/avatar.jpg`,
  jobTitle: 'Software Engineer III',
  description: 'Tech Lead and Data & AI Platform Engineer at Deloitte, and Apache Airflow Champion, with 10+ years building multi-cloud data pipelines on GCP, AWS, and Azure.',
  worksFor: {
    '@type': 'Organization',
    name: 'Deloitte Digital',
    url: 'https://www.deloittedigital.com',
  },
  alumniOf: {
    '@type': 'CollegeOrUniversity',
    name: 'CVR College of Engineering',
  },
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Hyderabad',
    addressCountry: 'IN',
  },
  knowsAbout: [
    'Apache Airflow',
    'Data Engineering',
    'Google Cloud Platform',
    'Amazon Web Services',
    'Microsoft Azure',
    'Apache Spark',
    'Databricks',
    'Identity Resolution',
    'Python',
    'Kubernetes',
  ],
  award: 'Astronomer Champions Program – Apache Airflow Champion (Cohort 3)',
  sameAs: [
    'https://linkedin.com/in/traviteja',
    'https://github.com/traviteja-git',
    'https://medium.com/@t_raviteja',
    'https://www.astronomer.io/blog/introducing-cohort-3-astronomer-champions-program-apache-airflow/',
  ],
};

/** Full WebSite entity, emitted on the home page. */
export const website = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  name: 'Raviteja Tholupunoori',
  url: `${SITE}/`,
  inLanguage: 'en',
  publisher: { '@id': PERSON_ID },
};
