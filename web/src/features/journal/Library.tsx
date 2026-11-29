import { createLibraryTransport, emptyJournal, loadLibraryDetail, loadLibraryPage, type ApiRequester } from '@levelmaxing/client-core';
import { isLibraryId, libraryCategories, parseLibraryCategory, readBundledGuide, type LibraryCard, type LibraryDetail, type LibraryQuery } from '@levelmaxing/contracts';
import { useEffect, useMemo, useState } from 'react';
import { Button, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useWorkspace } from '../workspace/index.tsx';

type Browse = { cards: readonly LibraryCard[]; next: string | null; source: 'server' | 'bundle'; version: number };
export function Library({ request }: { request: ApiRequester }) {
  const transport = useMemo(() => createLibraryTransport(request), [request]);
  const section = useWorkspace('journal');
  const journal = section.value ?? emptyJournal;
  const [query, setQuery] = useState<LibraryQuery>({});
  const [mode, setMode] = useState<'all' | 'saved'>('all');
  const [page, setPage] = useState<Browse>();
  const [more, setMore] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>();
  const [loaded, setLoaded] = useState<{ id: string; data?: LibraryDetail; source: 'server' | 'bundle' }>();
  const detail = loaded?.id === selected ? loaded : undefined;
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError('');
    void loadLibraryPage(transport, { ...query, after: more ?? undefined }, controller.signal).then(({ data, source }) => {
      if (controller.signal.aborted) return;
      setPage(prior => {
        const sameCatalog = prior?.source === source && prior.version === data.catalogVersion;
        const byId = new Map((more && sameCatalog ? [...prior.cards, ...data.cards] : data.cards).map(card => [card.id, card]));
        return { cards: [...byId.values()], next: data.nextAfter, source, version: data.catalogVersion };
      });
    }).catch(() => { if (!controller.signal.aborted) setError('Could not open the catalog. Try again.'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [more, query, revision, transport]);

  useEffect(() => {
    const controller = new AbortController();
    if (selected && isLibraryId(selected)) void loadLibraryDetail(transport, selected, controller.signal).then(result => {
      if (!controller.signal.aborted) setLoaded({ id: selected, ...result });
    }).catch(() => { if (!controller.signal.aborted) setLoaded({ id: selected, source: 'bundle' }); });
    return () => controller.abort();
  }, [selected, transport]);

  const savedIds = new Set(journal.bookmarks);
  return <Page title="Library" description="Exercise, nutrition and progress guides.">
    <div className="split">
      <div className="stack">
        <Panel title="Browse guides">
          <div className="actions"><Button secondary={mode !== 'all'} aria-pressed={mode === 'all'} onClick={() => setMode('all')}>All guides</Button>
            <Button secondary={mode !== 'saved'} aria-pressed={mode === 'saved'} onClick={() => setMode('saved')}>Bookmarked guides</Button></div>
          {mode === 'all' && <SubmitForm label="Search guides" success="" onSave={data => {
            setPage(undefined); setMore(null); setQuery({ q: text(data, 'query'), category: parseLibraryCategory(text(data, 'category')) });
          }}><div className="fields"><label>Search<input name="query" type="search" maxLength={80} defaultValue={query.q} /></label>
            <label>Category<select name="category" defaultValue={query.category ?? ''}><option value="">All categories</option>
              {libraryCategories.map(item => <option key={item}>{item}</option>)}</select></label></div></SubmitForm>}
          {mode === 'all' && <>
            {error && <Notice error>{error} <Button secondary onClick={() => setRevision(value => value + 1)}>Retry</Button></Notice>}
            {busy && <Notice>Loading guides…</Notice>}
            {page?.source === 'bundle' && <Notice>Showing the built-in guide library.</Notice>}
            {page?.cards.length === 0 && <p>No matching guides.</p>}
            {page?.cards.map(card => <div className="list-row" key={card.id}>
              <span className="eyebrow">{card.category}</span><h3>{card.title}</h3><p>{card.summary}</p>
              <Button secondary onClick={() => setSelected(card.id)}>Read {card.title}</Button>
            </div>)}
            {page?.next && <Button secondary disabled={busy} onClick={() => setMore(page.next)}>Load more guides</Button>}
          </>}
          {mode === 'saved' && <>{!savedIds.size && <p>Bookmark a guide to find it here again.</p>}
            {[...savedIds].map(guide => <Button secondary key={guide} onClick={() => setSelected(guide)}>
              {readBundledGuide(guide)?.guide.title ?? guide.replaceAll('-', ' ')}
            </Button>)}</>}
        </Panel>
      </div>
      <Panel title={detail?.data?.guide.title ?? 'Guide reader'}>
        {!selected ? <p>Choose a guide to read it here.</p> : !detail ? <Notice>Opening guide…</Notice> :
          detail.data ? <><p>{detail.data.guide.summary}</p>
            <ol className="guide-steps">{detail.data.guide.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
            {detail.source === 'bundle' && <p>Built-in guide</p>}</> : <Notice error>This guide is unavailable.</Notice>}
        {selected && detail && (detail.data || savedIds.has(selected)) && <SubmitForm key={selected} disabled={section.status === 'loading' || section.status === 'unavailable'}
          label={savedIds.has(selected) ? 'Remove bookmark' : 'Bookmark guide'} onSave={() => section.save({
            ...journal, bookmarks: savedIds.has(selected) ? journal.bookmarks.filter(id => id !== selected) : [...journal.bookmarks, selected],
          })} />}
      </Panel>
    </div>
  </Page>;
}
