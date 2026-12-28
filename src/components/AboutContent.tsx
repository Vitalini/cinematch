import { t } from '../i18n/index.ts';
import { BackLink } from './BackLink.tsx';
import { Theatre } from './Theatre.tsx';

const WIKIPEDIA = 'https://en.wikipedia.org/';
const CC_BY_SA = 'https://creativecommons.org/licenses/by-sa/4.0/';
const WIKIDATA = 'https://www.wikidata.org/';
const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const API_DOCS = 'https://github.com/Vitalini/cinematch/blob/main/docs/api.md';
const TMDB = 'https://www.themoviedb.org/';
const TMDB_TERMS = 'https://www.themoviedb.org/api-terms-of-use';
/** What TMDB staff wrote in public; the names are in the dictionary, in this order. */
const TMDB_STAFF = ['https://www.themoviedb.org/talk/6ac52980139e3595c9d6817c', 'https://www.themoviedb.org/talk/5accf23b0e0a267f9a00fc6d'];
/** Links to other sites open in a new tab, which gets no handle on this page and no referrer. */
const EXTERNAL = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** The About page body. The TMDB notice shows only when TMDB data is shown anywhere, and what it says of images only when they show. */
export function AboutContent({ showTmdb, showLogo = false, showImages = false }: { showTmdb: boolean; showLogo?: boolean; showImages?: boolean }) {
  const a = t.about;
  return (
    <div className="prose">
      <section aria-labelledby="about-title">
        <BackLink to="you" />
        <div className="opening">
          <Theatre strip />
          <h1 className="page-title" id="about-title">
            {a.title}
          </h1>
          <p className="lead">{a.lead}</p>
        </div>
      </section>
      <section aria-labelledby="how-title">
        <h2 className="section-title" id="how-title">
          {a.howTitle}
        </h2>
        {a.how.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </section>
      <section aria-labelledby="privacy-title">
        <h2 className="section-title" id="privacy-title">
          {a.privacyTitle}
        </h2>
        <p>{a.privacy}</p>
      </section>
      <section aria-labelledby="sources-title">
        <h2 className="section-title" id="sources-title">
          {a.sourcesTitle}
        </h2>
        <div className="sources">
          <div className="source panel" data-testid="credit-wikipedia">
            <h3>
              <a href={WIKIPEDIA} {...EXTERNAL}>
                {a.wikipediaTitle}
                <span className="visually-hidden">{a.newTab}</span>
              </a>
            </h3>
            <a className="licence" href={CC_BY_SA} {...EXTERNAL}>
              {a.wikipediaLicence}
              <span className="visually-hidden">{a.newTab}</span>
            </a>
            <p>{a.wikipedia}</p>
          </div>
          <div className="source panel" data-testid="credit-wikidata">
            <h3>
              <a href={WIKIDATA} {...EXTERNAL}>
                {a.wikidataTitle}
                <span className="visually-hidden">{a.newTab}</span>
              </a>
            </h3>
            <a className="licence" href={CC0} {...EXTERNAL}>
              {a.wikidataLicence}
              <span className="visually-hidden">{a.newTab}</span>
            </a>
            <p>{a.wikidata}</p>
          </div>
          {showTmdb && (
            <div className="source panel" data-testid="credit-tmdb">
              <h3>
                <a href={TMDB} {...EXTERNAL}>
                  {a.tmdbTitle}
                  <span className="visually-hidden">{a.newTab}</span>
                </a>
              </h3>
              {showLogo && <img src="/tmdb-logo.svg" alt={a.tmdbLogoAlt} className="tmdb-logo" />}
              <a className="licence" href={TMDB_TERMS} {...EXTERNAL}>
                {a.tmdbTerms}
                <span className="visually-hidden">{a.newTab}</span>
              </a>
              {a.tmdbStaff.map((name, i) => (
                <a key={name} className="licence" href={TMDB_STAFF[i]} {...EXTERNAL}>
                  {name}
                  <span className="visually-hidden">{a.newTab}</span>
                </a>
              ))}
              <p>{a.tmdbUse}</p>
              <p>{a.tmdbWatch}</p>
              {showImages && <p>{a.tmdbImages}</p>}
              {showImages && <p>{a.tmdbSees}</p>}
              <p>{a.tmdbToken}</p>
              <p>{a.tmdb}</p>
            </div>
          )}
          <div className="source panel">
            <h3>{a.codeTitle}</h3>
            <p>{a.code}</p>
            <a className="licence" href={API_DOCS} {...EXTERNAL}>
              {a.api}
              <span className="visually-hidden">{a.newTab}</span>
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
