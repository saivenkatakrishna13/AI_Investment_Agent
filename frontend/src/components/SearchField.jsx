import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, Loader2, Search, X } from 'lucide-react';
import { searchSymbols } from '../lib/api';
import RequestStatus from './RequestStatus';

/**
 * One combobox component for both views: the hero copy and the compact header.
 * The parent decides which one is mounted, so there is only ever one field.
 */
export default function SearchField({
  value,
  onValueChange,
  onSubmit,
  variant = 'hero',
  autoFocus = false,
  label = 'Search a company or ticker',
}) {
  const listId = useId();
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const lastPickedRef = useRef(null);
  const typedRef = useRef('');
  const requestIdRef = useRef(0);

  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [state, setState] = useState('idle'); // idle | typing | ready | empty | error
  const [lookupStart, setLookupStart] = useState(null);
  const [live, setLive] = useState('');

  const hero = variant === 'hero';

  const closeList = useCallback(() => {
    setOpen(false);
    setActiveIndex(-1);
  }, []);

  // Submitting ends the suggestion session: a slow response must not reopen it.
  const commit = useCallback(() => {
    requestIdRef.current += 1;
    abortRef.current?.abort();
    setSuggestions([]);
    setState('idle');
    closeList();
  }, [closeList]);

  const pick = useCallback(
    (item) => {
      lastPickedRef.current = item.symbol;
      onValueChange(item.symbol);
      commit();
      onSubmit(item.symbol);
    },
    [commit, onSubmit, onValueChange]
  );

  useEffect(() => {
    if (autoFocus && window.matchMedia('(min-width: 900px)').matches) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [autoFocus]);

  useEffect(() => {
    const term = value.trim();
    setLookupStart(null);

    if (term.length < 2) {
      setSuggestions([]);
      setState('idle');
      setLive('');
      closeList();
      return undefined;
    }

    if (lastPickedRef.current && lastPickedRef.current.toUpperCase() === term.toUpperCase()) {
      return undefined;
    }

    // The app also sets this field (opening a saved report). Only the user's own
    // typing may start a suggestion request.
    if (typedRef.current !== value) {
      setSuggestions([]);
      setState('idle');
      return undefined;
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setState('typing');

    const timer = window.setTimeout(async () => {
      if (requestIdRef.current !== requestId) return;
      // A value set by the app (opening a saved report) must not fire a provider
      // request; suggestions belong to the user's own typing.
      if (document.activeElement !== inputRef.current) {
        setState('idle');
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLookupStart(performance.now());

      try {
        const results = await searchSymbols(term, { signal: controller.signal });
        if (requestIdRef.current !== requestId) return;

        const focused = document.activeElement === inputRef.current;
        setSuggestions(results);
        setOpen(results.length > 0 && focused);
        setActiveIndex(-1);
        setState(results.length > 0 ? 'ready' : 'empty');
        setLive(
          results.length > 0
            ? `${results.length} ${results.length === 1 ? 'match' : 'matches'} available.`
            : `No matches for ${term}.`
        );
      } catch (err) {
        if (err.name === 'AbortError' || requestIdRef.current !== requestId) return;
        setSuggestions([]);
        setOpen(false);
        setState('error');
        setLive('Search suggestions are unavailable. You can still press Enter.');
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      requestIdRef.current += 1;
      abortRef.current?.abort();
    };
  }, [value, closeList]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      document.getElementById(`${listId}-${activeIndex}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, listId, open]);

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowDown' && suggestions.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
      return;
    }
    if (event.key === 'ArrowUp' && suggestions.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      return;
    }
    if (event.key === 'Escape') {
      if (state === 'typing') commit();
      if (open) {
        event.preventDefault();
        closeList();
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && activeIndex >= 0 && suggestions[activeIndex]) {
        pick(suggestions[activeIndex]);
      } else if (value.trim()) {
        commit();
        lastPickedRef.current = value.trim();
        onSubmit(value.trim());
      }
    }
  };

  const showTyping = state === 'typing';
  const showEmpty = state === 'empty' && !open;
  const showError = state === 'error';

  return (
    <div
      className={`search-field ${hero ? 'search-hero' : 'search-compact'}`}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (showTyping) commit();
        else closeList();
      }}
    >
      <div className="search-bar">
        <Search
          aria-hidden="true"
          className="shrink-0 text-[var(--muted)]"
          size={hero ? 21 : 17}
        />
        <input
          ref={inputRef}
          id={`search-${listId}`}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          aria-label={label}
          autoComplete="off"
          spellCheck="false"
          placeholder={hero ? 'Search company or ticker' : 'Search another company'}
          value={value}
          onChange={(event) => {
            lastPickedRef.current = null;
            typedRef.current = event.target.value;
            onValueChange(event.target.value);
            setSuggestions([]);
            if (open) closeList();
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suggestions.length > 0 && value.trim().length >= 2) setOpen(true);
          }}
          className={`min-w-0 flex-1 bg-transparent text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none ${
            hero ? 'text-base' : 'text-sm'
          }`}
        />

        {showTyping ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin text-[var(--brand)]" />
        ) : null}

        {value ? (
          <button
            type="button"
            onClick={() => {
              lastPickedRef.current = null;
              onValueChange('');
              setSuggestions([]);
              closeList();
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="shrink-0 rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        ) : null}

        <button
          type="submit"
          onClick={() => {
            if (!value.trim()) {
              inputRef.current?.focus();
              return;
            }
            commit();
            lastPickedRef.current = value.trim();
            onSubmit(value.trim());
          }}
          className="search-submit"
          aria-label="Research"
        >
          <span>Research</span>
          <ArrowRight size={hero ? 18 : 16} aria-hidden="true" />
        </button>
      </div>

      <span role="status" aria-live="polite" className="sr-only">
        {live}
      </span>

      {showTyping && lookupStart !== null && (
        <RequestStatus key={lookupStart} startedAt={lookupStart} suggestions />
      )}

      {open && suggestions.length > 0 ? (
        <ul
          id={listId}
          role="listbox"
          data-lenis-prevent=""
          aria-label="Company matches"
          className="surface absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-80 overflow-auto p-1"
        >
          {suggestions.map((item, index) => {
            const active = index === activeIndex;
            return (
              <li
                key={`${item.symbol}-${index}`}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={active}
                onMouseEnter={() => setActiveIndex(index)}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(item)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 ${
                  active ? 'bg-[var(--surface-2)]' : ''
                }`}
              >
                <span className="num shrink-0 rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ink)]">
                  {item.symbol}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-[var(--ink-2)]">
                  {item.description || item.symbol}
                </span>
                {item.type && item.type !== 'Common Stock' ? (
                  <span className="shrink-0 text-[10px] uppercase tracking-wide text-[var(--muted)]">
                    {item.type}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {showEmpty ? (
        <p className="mt-2 text-xs text-[var(--muted)]" role="status">
          No matches for “{value.trim()}”. Press Enter to try the ticker anyway.
        </p>
      ) : null}

      {showError ? (
        <p className="mt-2 text-xs text-[var(--warn)]">
          Suggestions are unavailable. Press Enter to research “{value.trim()}”.
        </p>
      ) : null}
    </div>
  );
}
