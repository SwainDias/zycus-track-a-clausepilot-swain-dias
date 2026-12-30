import { useState } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ChevronRight, CircleCheck, Clock3, Download, FileText, Files, FolderOpen, LayoutDashboard, Menu, PanelLeftClose, PanelLeftOpen, Plus, Search, X } from 'lucide-react'
import { api, demo } from './api'
import { status } from './model'
import { Button, ErrorMessage, Loading } from './ui'
import { Workflow } from './Workflow'
import { TemplatePicker } from './Templates'

const nav = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/new', label: 'Create contract', icon: Plus },
  { path: '/contracts', label: 'My contracts', icon: FolderOpen },
  { path: '/templates', label: 'Templates', icon: Files },
]
const metrics = [
  { label: 'Total contracts', icon: Files, tone: 'blue' },
  { label: 'Draft', icon: FileText, tone: 'gray' },
  { label: 'Pending review', icon: Clock3, tone: 'amber' },
  { label: 'Completed', icon: CircleCheck, tone: 'teal' },
]
const date = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
import { download } from './download'
function Contracts({ dashboard = false }) {
  const query = useQuery({
    queryKey: ['contracts'], queryFn: api.getContracts,
    refetchInterval: q => !demo && q.state.data?.some(d => d.step === 2 && !d.failure) ? 2000 : false,
  })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [error, setError] = useState<unknown>()
  const navigate = useNavigate()
  if (query.isPending) return <Loading />
  if (query.error) return <ErrorMessage error={query.error} retry={query.refetch} />
  const contracts = query.data
  const results = contracts.filter(d => (!filter || status(d) === filter) &&
    [d.name, d.inputs['RECEIVING PARTY'], d.template.type].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return <>
    <div className="heading">
      <div><h1>{dashboard ? 'Dashboard' : 'My contracts'}</h1>
        <p className="muted">{dashboard ? 'Track your contracts and pick up where you left off.' : 'Find a contract to resume, edit or download.'}</p>
      </div>
      <Button asChild><Link to="/new"><Plus />Create contract</Link></Button>
    </div>
    {dashboard && <div className="metrics">{metrics.map(({ label, icon: Icon, tone }, index) =>
      <button className="panel metric" key={label} onClick={() => setFilter(index ? label : '')} aria-pressed={filter === (index ? label : '')}>
        <span className={'tile ' + tone}><Icon /></span>
        <span><span className="muted">{label}</span><strong>{contracts.filter(d => !index || status(d) === label).length}</strong></span>
      </button>)}</div>}
    {error && <ErrorMessage error={error} />}
    <section className="panel">
      <div className="toolbar">
        <h2>{dashboard ? 'Recent contracts' : 'All contracts'}</h2>
        <div className="row filters">
          <label className="search"><Search /><input type="search" aria-label="Search contracts" placeholder="Search contracts" value={search} onChange={e => setSearch(e.target.value)} /></label>
          <select aria-label="Filter by status" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">All statuses</option>
            {['Draft', 'Analyzing', 'Pending review', 'Completed'].map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table><thead><tr><th>Contract name</th><th>Counterparty</th><th>Type</th><th>Created</th>
          {!dashboard && <th>Last updated</th>}<th>Status</th><th>Actions</th></tr></thead>
          <tbody>{results.slice(0, dashboard ? 5 : undefined).map(d => <tr key={d.id} onClick={() => navigate('/contracts/' + d.id)}>
            <td><Link className="row name" to={'/contracts/' + d.id}><FileText />{d.name}</Link></td>
            <td>{d.inputs['RECEIVING PARTY'] || d.inputs['COUNTERPARTY'] || '—'}</td>
            <td>{d.template.type.includes('Disclosure') ? 'Mutual NDA' : d.template.type}</td>
            <td>{date(d.created)}</td>{!dashboard && <td>{date(d.updated)}</td>}
            <td><span className={'badge ' + ['gray','gray','blue','amber','teal'][d.step]}>{d.failure ? 'Retry analysis' : status(d)}</span></td>
            <td><div className="row">
              {d.step === 4 && <button className="icon" title="Download Word" aria-label={'Download ' + d.name} onClick={e => {
                e.stopPropagation()
                download(d).catch(setError)
              }}><Download /></button>}
              <ChevronRight className="muted" />
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>
      {!results.length && <p className="empty">{contracts.length ? 'No matching contracts. Try changing your search or filters.' : 'Create your first contract using a Word template or the sample NDA.'}</p>}
      {dashboard && <Link className="table-footer row" to="/contracts">View all contracts <ArrowRight /></Link>}
    </section>
  </>
}
function DraftPage() {
  const id = useParams().id!
  const query = useQuery({ queryKey: ['draft', id], queryFn: () => api.getDraft(id), gcTime: 0 })
  if (query.isPending) return <Loading />
  if (query.error) return <ErrorMessage error={query.error} retry={query.refetch} />
  return <Workflow key={id} initial={query.data} />
}
function NewContract({ library = false }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  return <TemplatePicker library={library} onSelect={async template => {
    const draft = await api.createDraft(template)
    client.setQueryData(['draft', draft.id], draft)
    await client.invalidateQueries({ queryKey: ['contracts'] })
    navigate('/contracts/' + draft.id)
  }} />
}
export default function App() {
  const [collapsed, setCollapsed] = useState(false)
  const [mobile, setMobile] = useState(false)
  const path = useLocation().pathname
  const label = nav.find(item => item.path === path)?.label ?? 'Contract workspace'
  return <div className={collapsed ? 'shell collapsed' : 'shell'}>
    {mobile && <button aria-label="Close menu" className="overlay" onClick={() => setMobile(false)} />}
    <aside className={mobile ? 'visible' : ''}>
      <Link to="/" className="brand" onClick={() => setMobile(false)}>
        <span className="logo"><FileText /></span><span>ClausePilot</span>
      </Link>
      <button className="mobile icon" aria-label="Close navigation" onClick={() => setMobile(false)}><X /></button>
      <nav>{nav.map(({ path, label, icon: Icon }) => <NavLink key={path} to={path} end title={label} aria-label={label} onClick={() => setMobile(false)}>
        <Icon /><span>{label}</span>
      </NavLink>)}</nav>
      <button className="collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}<span>Collapse sidebar</span>
      </button>
    </aside>
    <div className="main">
      <header>
        <div className="row"><button className="mobile icon" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu /></button>
          <Link to="/" className="muted crumb">Workspace</Link><ChevronRight className="crumb" />{label}
        </div>
        <div className="row">{demo && <span className="badge blue">Demo mode</span>}<span className="avatar">{demo ? 'DS' : 'CP'}</span><span className="profile">{demo ? 'Demo user' : 'Local workspace'}</span></div>
      </header>
      <main><Routes>
        <Route path="/" element={<Contracts dashboard />} />
        <Route path="/contracts" element={<Contracts />} />
        <Route path="/new" element={<NewContract />} />
        <Route path="/templates" element={<NewContract library />} />
        <Route path="/contracts/:id" element={<DraftPage />} />
        <Route path="*" element={<Link to="/">Return to dashboard</Link>} />
      </Routes></main>
    </div>
  </div>
}
