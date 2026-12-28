export function PersonInput({ React, ui, t, field, value, query, setQuery, select, local, cache, invoke, disabled }) {
  const id = React.useId();
  const [focused, focus] = React.useState(false);
  const [composing, compose] = React.useState(false);
  const [result, setResult] = React.useState(null);
  const [index, highlight] = React.useState(-1);
  const list = React.useRef(null);
  const term = query.trim().toLowerCase();
  const open = focused && !composing && term.length >= 2;
  const current = result?.term === term ? result : null;
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(async () => {
      if (!cache.has(term)) cache.set(term, invoke("search-people", { query:term }));
      try {
        const { people } = await cache.get(term);
        if (active) setResult({ term, people });
      } catch {
        cache.delete(term);
        if (active) setResult({ term, failed:true });
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [term, open, cache, invoke]);

  const options = [];
  if (open) for (const p of local) {
    if ([p.name,p.email,p.department].some(x => x?.toLowerCase().includes(term))) options.push(p);
  }
  for (const person of current?.people || []) {
    const same = options.findIndex(p => (p.key && p.key === person.key) ||
      (p.email && p.email.toLowerCase() === person.email?.toLowerCase()));
    if (same < 0) options.push(person);
    else if (options[same].id) options[same] = { ...person, key:null, id:options[same].id };
  }
  React.useLayoutEffect(() => {
    if (!open) return;
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});
    if (index < 0) list.current?.scrollIntoView({block:"nearest"});
  }, [open, index, options.length]);
  const close = () => { focus(false); highlight(-1); };
  const choose = p => {
    if (composing || !p) return;
    select(p); setQuery(""); close();
  };
  const invalid = !!term && !composing;
  return <div className="spi-edit-field">
    <label className="spi-label" htmlFor={id}>{field.title}{field.required && " *"}</label>
    <div className="spi-person">
      <span>{value.name || t.nobody}{value.email && <small> · {value.email}</small>}</span>
      {!field.required && (value.id || value.key || query) && <ui.Button variant="ghost" size="sm" disabled={disabled}
        onClick={() => choose({id:null,key:null,name:""})}>{t.clear}</ui.Button>}
    </div>
    <ui.Input id={id} role="combobox" aria-autocomplete="list" autoComplete="off" aria-expanded={open}
      aria-controls={open ? id+"-list" : undefined} aria-activedescendant={open && index >= 0 ? id+"-"+index : undefined}
      aria-invalid={invalid} aria-describedby={invalid ? id+"-hint" : undefined}
      value={query} placeholder={t.personHint} disabled={disabled}
      onCompositionStart={() => {compose(true); highlight(-1);}}
      onCompositionEnd={e => {compose(false); setQuery(e.currentTarget.value);}}
      onChange={e => {setQuery(e.target.value); highlight(-1); focus(true);}}
      onFocus={() => focus(true)} onBlur={close}
      onKeyDown={e => {
        if (composing || e.nativeEvent.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
        if ((e.key === "ArrowDown" || e.key === "ArrowUp") && term.length >= 2) {
          e.preventDefault(); focus(true);
          if (options.length) highlight(e.key === "ArrowDown" ? (index+1)%options.length : index<=0 ? options.length-1 : index-1);
        }
        if (e.key === "Enter" && open) { e.preventDefault(); choose(options[index]); }
        if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); }
      }}/>
    {open && <div className="spi-people" ref={list}>
      <div role="listbox" id={id+"-list"} aria-label={field.title}>
        {options.map((p,i) => <div role="option" key={p.id || p.key} id={id+"-"+i} aria-selected={index===i}
          onMouseDown={e => e.preventDefault()} onClick={() => choose(p)}>
          {p.name}<small>{[p.department,p.email].filter(Boolean).join(" · ")}</small>
        </div>)}
      </div>
      <small role="status" aria-live="polite">{!current ? t.searching : current.failed ? t.peopleFailed : !options.length ? t.noPeople : ""}</small>
    </div>}
    {invalid && <small id={id+"-hint"}>{t.choosePerson}</small>}
  </div>;
}
