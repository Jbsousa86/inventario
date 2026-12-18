import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useSearchParams } from 'react-router-dom'
import {
  Archive,
  Building2,
  Camera,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Edit3,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import {
  archiveEnvironment,
  archiveItem,
  createCategory,
  createEnvironment,
  loadInventoryData,
  replaceInventoryPhoto,
  saveInstitution,
  saveItem,
  setEnvironmentConfirmed,
  updateEnvironment,
  loadDeletionAudit,
  saveDeletionPassword,
} from './services/inventory'
import { exportPhotographicReport } from './services/photographic-report'
import { isSupabaseConfigured, supabase } from './services/supabase'
import './App.css'

const emptyData = {
  institution: { name: '', responsible: '', period: '' },
  environments: [],
  categories: [],
  items: [],
}

function App() {
  const [session, setSession] = useState(null)
  const [authStatus, setAuthStatus] = useState(isSupabaseConfigured ? 'checking' : 'ready')
  const [profileCheckedUserId, setProfileCheckedUserId] = useState(null)
  const [profile, setProfile] = useState(null)
  const [profileError, setProfileError] = useState(null)
  const [data, setData] = useState(emptyData)
  const [dataStatus, setDataStatus] = useState('loading')
  const [dataOwnerId, setDataOwnerId] = useState(null)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined

    let active = true
    supabase.auth.getSession().then(({ data: result, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(`Não foi possível verificar a sessão: ${sessionError.message}`)
      setSession(result?.session ?? null)
      setAuthStatus('ready')
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthStatus('ready')
      setError('')
      setNotice('')
      if (!nextSession) {
        setProfile(null)
        setProfileCheckedUserId(null)
        setProfileError(null)
        setDataOwnerId(null)
        setData(emptyData)
      }
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    let active = true

    if (!session) return () => { active = false }
    supabase
      .from('profiles')
      .select('id, name, role')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data: row, error: profileQueryError }) => {
        if (!active) return
        if (profileQueryError) {
          setProfileError({ userId: session.user.id, message: `Não foi possível validar o perfil: ${profileQueryError.message}` })
        } else if (!row || !['admin', 'operator'].includes(row.role)) {
          setProfileError({ userId: session.user.id, message: 'Este usuário não está cadastrado com um perfil válido no inventário.' })
        } else {
          setProfile(row)
          setProfileError(null)
        }
        setProfileCheckedUserId(session.user.id)
      })

    return () => { active = false }
  }, [session])

  useEffect(() => {
    let active = true
    if (!session || !profile) return () => { active = false }

    loadInventoryData()
      .then((loadedData) => {
        if (active) {
          setData(loadedData)
          setDataStatus('ready')
          setDataOwnerId(session.user.id)
          setError('')
        }
      })
      .catch((loadError) => {
        if (active) {
          setError(`Falha ao carregar os dados do Supabase: ${loadError.message}`)
          setDataStatus('error')
          setDataOwnerId(session.user.id)
        }
      })

    return () => { active = false }
  }, [session, profile])

  const refreshData = async () => {
    const loadedData = await loadInventoryData()
    setData(loadedData)
    setDataStatus('ready')
    setDataOwnerId(session.user.id)
  }

  const performMutation = async (action, successMessage) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await action()
      await refreshData()
      setNotice(result?.warning || successMessage)
      return true
    } catch (mutationError) {
      setError(`Não foi possível salvar: ${mutationError.message}`)
      return false
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) setError(`Não foi possível sair da conta: ${signOutError.message}`)
  }

  if (!isSupabaseConfigured) return <SetupRequired />
  if (authStatus === 'checking') return <LoadingScreen message="Verificando acesso..." />
  if (!session) return <LoginScreen />
  if (profileError?.userId === session.user.id) return <AccessDenied message={profileError.message} onSignOut={signOut} />
  if (profileCheckedUserId !== session.user.id || profile?.id !== session.user.id) return <LoadingScreen message="Validando acesso..." />
  if (dataOwnerId !== session.user.id) return <LoadingScreen message="Carregando inventário..." />

  return (
    <div className="app-shell">
      <aside className={mobileMenu ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <div className="brand-mark"><PackageCheck size={22} /></div>
          <div><strong>Inventário</strong><span>Institucional</span></div>
          <button className="icon-button sidebar-close" onClick={() => setMobileMenu(false)} aria-label="Fechar menu"><X size={20} /></button>
        </div>
        <nav>
          <NavLink to="/" end onClick={() => setMobileMenu(false)}><LayoutDashboard size={19} />Dashboard</NavLink>
          <NavLink to="/ambientes" onClick={() => setMobileMenu(false)}><Building2 size={19} />Ambientes</NavLink>
          <NavLink to="/materiais" onClick={() => setMobileMenu(false)}><PackageCheck size={19} />Materiais</NavLink>
          <NavLink to="/relatorios" onClick={() => setMobileMenu(false)}><ClipboardList size={19} />Relatórios</NavLink>
          {profile.role === 'admin' && <NavLink to="/auditoria" onClick={() => setMobileMenu(false)}><History size={19} />Auditoria</NavLink>}
          {profile.role === 'admin' && <NavLink to="/configuracoes" onClick={() => setMobileMenu(false)}><Settings size={19} />Configurações</NavLink>}
        </nav>
        <InstallAppButton />
        <div className="sidebar-user">
          <div className="avatar">{(profile.name || session.user.email || 'AD').slice(0, 2).toUpperCase()}</div>
          <div className="sidebar-user-details"><strong>{profile.name || session.user.email}</strong><span>{profile.role === 'admin' ? 'Administrador' : 'Operador'}</span></div>
          <button className="icon-button" onClick={signOut} aria-label="Sair da conta" title="Sair"><LogOut size={18} /></button>
        </div>
      </aside>
      {mobileMenu && <button className="backdrop" onClick={() => setMobileMenu(false)} aria-label="Fechar menu" />}
      <main>
        <header className="topbar">
          <button className="icon-button menu-button" onClick={() => setMobileMenu(true)} aria-label="Abrir menu"><Menu size={22} /></button>
          <div>
            <span className="eyebrow">Levantamento geral</span>
            <strong>{data.institution.name || 'Inventário Institucional'}</strong>
          </div>
          <span className="period-badge">Período {data.institution.period || 'não definido'}</span>
        </header>
        <div className="content">
          {error && <div className="feedback error" role="alert">{error}<button onClick={() => setError('')} aria-label="Fechar aviso"><X size={16} /></button></div>}
          {notice && <div className="feedback success" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Fechar aviso"><X size={16} /></button></div>}
          {dataStatus === 'error' ? (
            <section className="card load-error"><h2>Não foi possível abrir o inventário</h2><p>Confira a conexão, as políticas de acesso e a configuração do Supabase.</p><button className="secondary-button" onClick={() => refreshData().catch((loadError) => setError(loadError.message))}>Tentar novamente</button></section>
          ) : (
            <Routes>
              <Route path="/" element={<Dashboard data={data} />} />
              <Route path="/ambientes" element={<Ambientes data={data} profile={profile} busy={busy} onMutation={performMutation} />} />
              <Route path="/materiais" element={<Materiais data={data} userId={session.user.id} profile={profile} busy={busy} onMutation={performMutation} />} />
              <Route path="/relatorios" element={<Relatorios data={data} />} />
              <Route path="/auditoria" element={profile.role === 'admin' ? <Auditoria /> : <Navigate to="/" replace />} />
              <Route path="/configuracoes" element={profile.role === 'admin' ? <Configuracoes key={data.institution.id ?? 'new'} data={data} busy={busy} onMutation={performMutation} /> : <Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          )}
        </div>
      </main>
    </div>
  )
}

function SetupRequired() {
  return (
    <div className="auth-page">
      <section className="auth-card">
        <div className="brand-mark"><PackageCheck size={22} /></div>
        <h1>Configure o Supabase</h1>
        <p>Adicione <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> ao arquivo <code>.env</code> na raiz e reinicie o servidor.</p>
      </section>
    </div>
  )
}

function LoadingScreen({ message }) {
  return <div className="auth-page"><section className="auth-card"><span className="loader" /><p>{message}</p></section></div>
}

function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const signIn = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) setError(`Não foi possível entrar: ${signInError.message}`)
    setLoading(false)
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <div className="brand-mark"><PackageCheck size={22} /></div>
          <span className="eyebrow">Acesso ao inventário</span>
        <h1>Inventário Institucional</h1>
          <p>Entre com sua conta cadastrada no inventário.</p>
        <form className="form-grid" onSubmit={signIn}>
          <label>E-mail<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Senha<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          {error && <div className="feedback error" role="alert">{error}</div>}
          <button className="primary-button full" disabled={loading}>{loading ? 'Entrando...' : 'Entrar'}</button>
        </form>
        <InstallAppButton />
      </section>
    </div>
  )
}

function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState(null)
  const [installed, setInstalled] = useState(() => (
    typeof window !== 'undefined'
    && (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true)
  ))
  const [showIosHelp, setShowIosHelp] = useState(false)
  const [error, setError] = useState('')
  const isIos = typeof navigator !== 'undefined'
    && (/iphone|ipad|ipod/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const handleInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
    }

    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  const install = async () => {
    if (!installPrompt) return
    setError('')
    try {
      await installPrompt.prompt()
      const choice = await installPrompt.userChoice
      if (choice.outcome === 'accepted') setInstalled(true)
      setInstallPrompt(null)
    } catch (installError) {
      setError(`Não foi possível iniciar a instalação: ${installError.message}`)
    }
  }

  if (installed) return null
  if (!installPrompt && !isIos) return null

  return <>
    <button className="install-app-button secondary-button" onClick={isIos ? () => setShowIosHelp(true) : install}>
      <Download size={17} />{isIos ? 'Como instalar no iPhone' : 'Instalar aplicativo'}
    </button>
    {error && <p className="install-error" role="alert">{error}</p>}
    {showIosHelp && <Modal title="Adicionar à Tela de Início" onClose={() => setShowIosHelp(false)}>
      <div className="ios-install-help">
        <p>No iPhone ou iPad, abra este app no <strong>Safari</strong> e siga estes passos:</p>
        <ol><li>Toque no botão <strong>Compartilhar</strong>.</li><li>Escolha <strong>Adicionar à Tela de Início</strong>.</li><li>Toque em <strong>Adicionar</strong> para instalar.</li></ol>
        <button className="primary-button full" onClick={() => setShowIosHelp(false)}>Entendi</button>
      </div>
    </Modal>}
  </>
}

function AccessDenied({ message, onSignOut }) {
  return (
    <div className="auth-page">
      <section className="auth-card">
        <div className="brand-mark"><PackageCheck size={22} /></div>
        <h1>Acesso não autorizado</h1>
        <p>{message}</p>
        <p>Confirme que o perfil desse usuário foi cadastrado na tabela <code>profiles</code> com a função <code>admin</code> ou <code>operator</code>.</p>
        <button className="secondary-button full" onClick={onSignOut}>Sair</button>
      </section>
    </div>
  )
}

function PageHeader({ title, subtitle, action }) {
  return <div className="page-header"><div><h1>{title}</h1><p>{subtitle}</p></div>{action}</div>
}

function Dashboard({ data }) {
  const activeItems = data.items.filter((item) => !item.archived)
  const activeEnvironments = data.environments.filter((item) => !item.archived)
  const totalItems = activeItems.reduce((sum, item) => sum + Number(item.quantity), 0)
  const confirmed = activeEnvironments.filter((environment) => environment.confirmed).length
  const progress = activeEnvironments.length ? Math.round((confirmed / activeEnvironments.length) * 100) : 0
  const conditionCounts = ['Bom', 'Regular', 'Ruim', 'Inservível'].map((condition) => ({
    condition,
    value: activeItems.filter((item) => item.condition === condition).reduce((sum, item) => sum + Number(item.quantity), 0),
  }))
  const categoryCounts = data.categories.map((category) => ({
    category,
    value: activeItems.filter((item) => item.category === category).reduce((sum, item) => sum + Number(item.quantity), 0),
  }))

  return (
    <>
      <PageHeader title="Visão geral" subtitle="Acompanhe o andamento do levantamento patrimonial." />
      <div className="stats-grid">
        <StatCard icon={<PackageCheck />} label="Total de materiais" value={totalItems} detail={`${activeItems.length} registros`} color="blue" />
        <StatCard icon={<Building2 />} label="Ambientes" value={activeEnvironments.length} detail={`${confirmed} concluídos`} color="violet" />
        <StatCard icon={<Archive />} label="Categorias" value={data.categories.length} detail="Tipos cadastrados" color="orange" />
        <StatCard icon={<PackageCheck />} label="Levantamento" value={`${progress}%`} detail={`${confirmed} de ${activeEnvironments.length}`} color="green" />
      </div>
      <div className="dashboard-grid">
        <section className="card chart-card">
          <div className="card-title"><div><h2>Materiais por categoria</h2><p>Quantidade de itens</p></div></div>
          <div className="bars">
            {categoryCounts.map((row, index) => {
              const max = Math.max(...categoryCounts.map((item) => item.value), 1)
              return <div className="bar-row" key={row.category}><span>{row.category}</span><div className="bar-track"><div className={`bar bar-${index % 4}`} style={{ width: `${(row.value / max) * 100}%` }} /></div><strong>{row.value}</strong></div>
            })}
            {!categoryCounts.length && <p className="empty-state">As categorias aparecerão aqui.</p>}
          </div>
        </section>
        <section className="card">
          <div className="card-title"><div><h2>Estado de conservação</h2><p>Distribuição atual</p></div></div>
          <div className="condition-list">
            {conditionCounts.map((row) => <div className="condition-row" key={row.condition}><span className={`condition-dot ${normalizeStatus(row.condition)}`} /><span>{row.condition}</span><strong>{row.value}</strong></div>)}
          </div>
        </section>
        <section className="card environments-card">
          <div className="card-title"><div><h2>Ambientes</h2><p>Andamento do levantamento</p></div></div>
          <div className="environment-progress">
            {activeEnvironments.map((environment) => <Link className="environment-progress-link" to={`/materiais?ambiente=${encodeURIComponent(environment.id)}`} key={environment.id} aria-label={`Abrir materiais de ${environment.name}`}><span className="environment-icon"><Building2 size={17} /></span><div><strong>{environment.name}</strong><span>{environment.type}</span></div><span className={environment.confirmed ? 'status confirmed' : 'status pending'}>{environment.confirmed ? 'Concluído' : 'Pendente'}</span><ChevronRight size={18} /></Link>)}
            {!activeEnvironments.length && <p className="empty-state">Cadastre o primeiro ambiente para iniciar.</p>}
          </div>
        </section>
      </div>
    </>
  )
}

function normalizeStatus(value) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function StatCard({ icon, label, value, detail, color }) {
  return <article className="stat-card"><span className={`stat-icon ${color}`}>{icon}</span><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div></article>
}

function Ambientes({ data, profile, busy, onMutation }) {
  const [modal, setModal] = useState(false)
  const [draft, setDraft] = useState({ name: '', type: 'Sala', responsible: '' })
  const [deletionTarget, setDeletionTarget] = useState(null)

  const save = async (event) => {
    event.preventDefault()
    if (!draft.name.trim()) return
    const saved = await onMutation(
      () => draft.id ? updateEnvironment(draft.id, draft) : createEnvironment(draft),
      draft.id ? 'Ambiente atualizado.' : 'Ambiente cadastrado.',
    )
    if (saved) {
      setDraft({ name: '', type: 'Sala', responsible: '' })
      setModal(false)
    }
  }

  const edit = (environment) => {
    setDraft({ id: environment.id, name: environment.name, type: environment.type || 'Sala', responsible: environment.responsible || '' })
    setModal(true)
  }

  const toggleConfirmed = (environment) => onMutation(
    () => setEnvironmentConfirmed(environment.id, !environment.confirmed),
    environment.confirmed ? 'Levantamento reaberto.' : 'Ambiente confirmado como concluído.',
  )

  const archive = (environment) => {
    const itemCount = data.items.filter((item) => item.environmentId === environment.id).length
    if (itemCount) return
    setDeletionTarget({ id: environment.id, name: environment.name, type: 'ambiente' })
  }

  const confirmArchive = async ({ actorName, password }) => {
    const archived = await onMutation(
      () => archiveEnvironment(deletionTarget.id, actorName, password),
      'Ambiente arquivado e registrado na auditoria.',
    )
    if (archived) setDeletionTarget(null)
  }

  return (
    <>
      <PageHeader title="Ambientes" subtitle="Gerencie salas, setores e locais da instituição." action={<button className="primary-button" onClick={() => setModal(true)}><Building2 size={18} />Novo ambiente</button>} />
      <div className="environment-grid">
        {data.environments.map((environment) => {
          const itemCount = data.items.filter((item) => item.environmentId === environment.id).reduce((sum, item) => sum + Number(item.quantity), 0)
          return <article className="environment-card card" key={environment.id}>
            <div className="environment-card-top">
              <span className="environment-icon large"><Building2 size={21} /></span>
              <div className="environment-card-actions">
                <button className="icon-button" disabled={busy} onClick={() => edit(environment)} aria-label={`Editar ${environment.name}`} title="Editar ambiente"><Edit3 size={16} /></button>
                <button className="icon-button danger" disabled={busy || profile.role !== 'admin' || itemCount > 0} onClick={() => archive(environment)} aria-label={`Arquivar ${environment.name}`} title={itemCount ? 'Mova os materiais antes de arquivar' : profile.role !== 'admin' ? 'Apenas administrador pode arquivar' : 'Arquivar ambiente'}><Archive size={16} /></button>
              </div>
              <span className={environment.confirmed ? 'status confirmed' : 'status pending'}>{environment.confirmed ? 'Concluído' : 'Pendente'}</span>
            </div>
            <h2>{environment.name}</h2><p>{environment.type}</p>
            <div className="environment-meta"><span><strong>{itemCount}</strong> materiais</span><span>Resp.: {environment.responsible || 'Não informado'}</span></div>
            <button className="secondary-button full" disabled={busy} onClick={() => toggleConfirmed(environment)}>{environment.confirmed ? 'Reabrir levantamento' : 'Confirmar conclusão'}</button>
          </article>
        })}
        {!data.environments.length && <section className="card empty-card"><h2>Nenhum ambiente cadastrado</h2><p>Adicione os locais onde o inventário será realizado.</p></section>}
      </div>
      {modal && <Modal title={draft.id ? 'Editar ambiente' : 'Novo ambiente'} onClose={() => { setModal(false); setDraft({ name: '', type: 'Sala', responsible: '' }) }}>
        <form className="form-grid" onSubmit={save}>
          <label>Nome do ambiente<input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Ex.: Sala de professores" /></label>
          <label>Tipo<select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })}><option>Sala</option><option>Biblioteca</option><option>Laboratório</option><option>Administrativo</option></select></label>
          <label>Responsável<input value={draft.responsible} onChange={(event) => setDraft({ ...draft, responsible: event.target.value })} placeholder="Nome do responsável" /></label>
          <div className="form-actions"><button type="button" className="secondary-button" onClick={() => { setModal(false); setDraft({ name: '', type: 'Sala', responsible: '' }) }}>Cancelar</button><button className="primary-button" disabled={busy} type="submit">{busy ? 'Salvando...' : 'Salvar ambiente'}</button></div>
        </form>
      </Modal>}
      {deletionTarget && <DeletionConfirmation target={deletionTarget} profile={profile} busy={busy} onClose={() => setDeletionTarget(null)} onConfirm={confirmArchive} />}
    </>
  )
}

function Materiais({ data, userId, profile, busy, onMutation }) {
  const [searchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [environmentFilter, setEnvironmentFilter] = useState(() => searchParams.get('ambiente') || '')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [conditionFilter, setConditionFilter] = useState('')
  const [sortBy, setSortBy] = useState('newest')
  const [modal, setModal] = useState(false)
  const [draft, setDraft] = useState(null)
  const [photoItem, setPhotoItem] = useState(null)
  const [photoIndex, setPhotoIndex] = useState(0)
  const [deletionTarget, setDeletionTarget] = useState(null)

  const filtered = useMemo(() => data.items.filter((item) => {
    const matchesSearch = item.name.toLowerCase().includes(search.toLowerCase())
    const matchesEnvironment = !environmentFilter || String(item.environmentId) === environmentFilter
    const matchesCategory = !categoryFilter || item.category === categoryFilter
    const matchesCondition = !conditionFilter || item.condition === conditionFilter
    return matchesSearch && matchesEnvironment && matchesCategory && matchesCondition && !item.archived
  }).sort((left, right) => {
    if (sortBy === 'name') return left.name.localeCompare(right.name, 'pt-BR')
    if (sortBy === 'quantity') return Number(right.quantity) - Number(left.quantity)
    return new Date(right.created_at || 0) - new Date(left.created_at || 0)
  }), [data.items, search, environmentFilter, categoryFilter, conditionFilter, sortBy])
  const totalQuantity = filtered.reduce((sum, item) => sum + Number(item.quantity), 0)
  const hasFilters = search || environmentFilter || categoryFilter || conditionFilter

  const clearFilters = () => {
    setSearch('')
    setEnvironmentFilter('')
    setCategoryFilter('')
    setConditionFilter('')
  }

  const openNew = () => {
    setDraft({ name: '', category: data.categories[0] || '', environmentId: data.environments[0]?.id || '', quantity: 1, condition: 'Bom', observations: '', photoFile: null, title: '', author: '', isbn: '', unit: '', batch: '', expiryDate: '' })
    setModal(true)
  }

  const openEdit = (item) => {
    setDraft({ ...item, photoFile: null })
    setModal(true)
  }

  const openPhotoGallery = (item) => {
    setPhotoItem(item)
    setPhotoIndex(0)
  }

  const replaceCurrentPhoto = async (file) => {
    const photo = photoItem.photos[photoIndex]
    const replaced = await onMutation(
      () => replaceInventoryPhoto(photo, file, photoItem.id, userId),
      'Fotografia substituída.',
    )
    if (replaced) setPhotoItem(null)
  }

  const save = async (event) => {
    event.preventDefault()
    if (!draft?.name.trim() || !draft.category || Number(draft.quantity) < 1) return
    const saved = await onMutation(() => saveItem(draft, userId), draft.id ? 'Material atualizado.' : 'Material cadastrado.')
    if (saved) {
      setDraft(null)
      setModal(false)
    }
  }

  const archive = (item) => {
    setDeletionTarget({ id: item.id, name: item.name, type: 'material' })
  }

  const confirmArchive = async ({ actorName, password }) => {
    const archived = await onMutation(
      () => archiveItem(deletionTarget.id, actorName, password),
      'Material arquivado e registrado na auditoria.',
    )
    if (archived) setDeletionTarget(null)
  }

  return (
    <>
      <PageHeader title="Materiais" subtitle="Cadastre, consulte e edite os itens inventariados." action={<button className="primary-button" onClick={openNew}><PackageCheck size={18} />Novo material</button>} />
      <div className="inventory-summary">
        <div><strong>{filtered.length}</strong><span>{filtered.length === 1 ? 'registro' : 'registros'}{hasFilters ? ' encontrados' : ' ativos'}</span></div>
        <span className="summary-divider" />
        <div><strong>{totalQuantity}</strong><span>unidades no resultado</span></div>
      </div>
      <section className="card table-card">
        <div className="filters">
          <label className="search-field"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar material" /></label>
          <select value={environmentFilter} onChange={(event) => setEnvironmentFilter(event.target.value)}><option value="">Todos os ambientes</option>{data.environments.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select>
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">Todas as categorias</option>{data.categories.map((item) => <option value={item} key={item}>{item}</option>)}</select>
          <select value={conditionFilter} onChange={(event) => setConditionFilter(event.target.value)}><option value="">Todos os estados</option><option>Bom</option><option>Regular</option><option>Ruim</option><option>Inservível</option></select>
          <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Ordenar materiais"><option value="newest">Mais recentes</option><option value="name">Nome A–Z</option><option value="quantity">Maior quantidade</option></select>
          {hasFilters && <button className="clear-filters" onClick={clearFilters}>Limpar filtros</button>}
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Material</th><th>Ambiente</th><th>Categoria</th><th>Quantidade</th><th>Estado</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {filtered.map((item) => {
                const environment = data.environments.find((row) => row.id === item.environmentId)
                return <tr key={item.id}>
                  <td><div className="material-cell">
                    {item.photo
                      ? <button className="photo-open-button" onClick={() => openPhotoGallery(item)} aria-label={`Visualizar ${item.photos.length} fotos de ${item.name}`} title={`Visualizar ${item.photos.length} fotos`}><img className="item-thumbnail" src={item.photo} alt="" /><span className="photo-count">{item.photos.length}</span></button>
                      : <span className="item-thumbnail-placeholder"><PackageCheck size={16} /></span>}
                    <span><strong>{item.name}</strong><span className="table-subtitle">{item.observations || 'Sem observações'}</span></span>
                  </div></td>
                  <td>{environment?.name || 'Não informado'}</td><td><span className="category-chip">{item.category}</span></td><td><strong>{item.quantity}</strong></td>
                  <td><span className={`condition-badge ${normalizeStatus(item.condition)}`}>{item.condition}</span></td>
                  <td><button className="icon-button" aria-label={`Editar ${item.name}`} disabled={busy} onClick={() => openEdit(item)}><Edit3 size={17} /></button><button className="icon-button danger" aria-label={`Arquivar ${item.name}`} title={profile.role !== 'admin' ? 'Apenas administrador pode arquivar' : 'Arquivar material'} disabled={busy || profile.role !== 'admin'} onClick={() => archive(item)}><Trash2 size={17} /></button></td>
                </tr>
              })}
            </tbody>
          </table>
          {!filtered.length && <div className="empty-state table-empty"><PackageCheck size={24} /><strong>{hasFilters ? 'Nenhum resultado encontrado' : 'Seu inventário ainda está vazio'}</strong><span>{hasFilters ? 'Tente remover alguns filtros ou alterar a busca.' : 'Cadastre o primeiro material para começar o levantamento.'}</span>{hasFilters ? <button className="secondary-button" onClick={clearFilters}>Limpar filtros</button> : <button className="primary-button" onClick={openNew}>Cadastrar material</button>}</div>}
        </div>
      </section>
      {modal && draft && <Modal title={draft.id ? 'Editar material' : 'Cadastrar material'} onClose={() => { setModal(false); setDraft(null) }}>
        <form className="form-grid two-columns" onSubmit={save}>
          <label className="span-two">Nome do material<input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Ex.: Projetor multimídia" /></label>
          <label>Ambiente<select value={draft.environmentId} onChange={(event) => setDraft({ ...draft, environmentId: event.target.value })}><option value="">Sem ambiente</option>{data.environments.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <label>Categoria<select required value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}><option value="">Selecione</option>{data.categories.map((item) => <option value={item} key={item}>{item}</option>)}</select></label>
          <label>Quantidade<input type="number" min="1" required value={draft.quantity} onChange={(event) => setDraft({ ...draft, quantity: event.target.value })} /></label>
          <label>Estado<select value={draft.condition} onChange={(event) => setDraft({ ...draft, condition: event.target.value })}><option>Bom</option><option>Regular</option><option>Ruim</option><option>Inservível</option></select></label>
          {draft.category === 'Livros' && <>
            <label>Título<input value={draft.title || ''} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
            <label>Autor<input value={draft.author || ''} onChange={(event) => setDraft({ ...draft, author: event.target.value })} /></label>
            <label className="span-two">ISBN<input value={draft.isbn || ''} onChange={(event) => setDraft({ ...draft, isbn: event.target.value })} /></label>
          </>}
          {draft.category === 'Laboratório' && <>
            <label>Unidade de medida<input value={draft.unit || ''} onChange={(event) => setDraft({ ...draft, unit: event.target.value })} placeholder="Ex.: ml, unidade, kg" /></label>
            <label>Lote<input value={draft.batch || ''} onChange={(event) => setDraft({ ...draft, batch: event.target.value })} /></label>
            <label className="span-two">Validade<input type="date" value={draft.expiryDate || ''} onChange={(event) => setDraft({ ...draft, expiryDate: event.target.value })} /></label>
          </>}
          <label className="span-two">Observações<textarea value={draft.observations || ''} onChange={(event) => setDraft({ ...draft, observations: event.target.value })} placeholder="Informações adicionais" /></label>
          <label className="photo-field span-two"><Camera size={20} /><span>{draft.photoFile?.name || (draft.photo ? 'Adicionar outra fotografia' : 'Fotografar ou selecionar imagem')}</span><input type="file" accept="image/*" capture="environment" onChange={(event) => setDraft({ ...draft, photoFile: event.target.files?.[0] || null })} /></label>
          <div className="form-actions span-two"><button type="button" className="secondary-button" onClick={() => { setModal(false); setDraft(null) }}>Cancelar</button><button className="primary-button" disabled={busy} type="submit">{busy ? 'Salvando...' : 'Salvar material'}</button></div>
        </form>
      </Modal>}
      {deletionTarget && <DeletionConfirmation target={deletionTarget} profile={profile} busy={busy} onClose={() => setDeletionTarget(null)} onConfirm={confirmArchive} />}
      {photoItem && <Modal title={`Fotografias — ${photoItem.name}`} onClose={() => setPhotoItem(null)} gallery>
        <div className="photo-gallery">
          <div className="photo-gallery-stage">
            <img src={photoItem.photos[photoIndex].url} alt={`Foto ${photoIndex + 1} de ${photoItem.name}`} />
          </div>
          <div className="photo-gallery-controls">
            <button className="secondary-button" disabled={photoItem.photos.length < 2} onClick={() => setPhotoIndex((photoIndex - 1 + photoItem.photos.length) % photoItem.photos.length)} aria-label="Foto anterior"><ChevronLeft size={18} />Anterior</button>
            <span>{photoIndex + 1} de {photoItem.photos.length}</span>
            <button className="secondary-button" disabled={photoItem.photos.length < 2} onClick={() => setPhotoIndex((photoIndex + 1) % photoItem.photos.length)} aria-label="Próxima foto">Próxima<ChevronRight size={18} /></button>
          </div>
          <label className={busy ? 'secondary-button photo-replace-button disabled' : 'secondary-button photo-replace-button'}>
            <Camera size={17} />Substituir esta foto
            <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) replaceCurrentPhoto(file)
            }} />
          </label>
          {photoItem.photos.length > 1 && <div className="photo-gallery-thumbnails">{photoItem.photos.map((photo, index) => <button className={index === photoIndex ? 'selected' : ''} key={photo.id} onClick={() => setPhotoIndex(index)} aria-label={`Ver foto ${index + 1}`}><img src={photo.url} alt="" /></button>)}</div>}
        </div>
      </Modal>}
    </>
  )
}

function Relatorios({ data }) {
  const [generatingReport, setGeneratingReport] = useState(false)
  const [reportError, setReportError] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewName, setPreviewName] = useState('')
  const [excelPreviewRows, setExcelPreviewRows] = useState(null)
  const visibleItems = data.items.filter((item) => !item.archived)

  useEffect(() => {
    if (!previewUrl) return undefined
    return () => URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const getExcelRows = () => visibleItems.map((item) => ({
      Material: item.name,
      Ambiente: data.environments.find((row) => row.id === item.environmentId)?.name || '',
      Categoria: item.category,
      Quantidade: item.quantity,
      Estado: item.condition,
      Observacoes: item.observations,
    }))

  const exportExcel = () => {
    const rows = getExcelRows()
    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventário')
    XLSX.writeFile(workbook, 'inventario-institucional.xlsx')
  }

  const createGeneralPdf = () => {
    const doc = new jsPDF()
    const environments = [...data.environments].sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'))
    const environmentIds = new Set(environments.map((environment) => environment.id))
    const groups = environments.map((environment) => ({
      name: environment.name,
      items: visibleItems.filter((item) => item.environmentId === environment.id),
    }))
    const unassignedItems = visibleItems.filter((item) => !environmentIds.has(item.environmentId))
    if (unassignedItems.length) groups.push({ name: 'Sem ambiente definido', items: unassignedItems })

    doc.setFontSize(18)
    doc.text(data.institution.name || 'Inventário Institucional', 14, 18, { maxWidth: 180 })
    doc.setFontSize(11)
    doc.text(`Inventário institucional - ${data.institution.period || ''}`, 14, 26)
    doc.text(`Responsável: ${data.institution.responsible || ''}`, 14, 33)
    doc.text(`Materiais: ${visibleItems.length}  |  Ambientes: ${environments.length}`, 14, 40)

    let startY = 49
    for (const group of groups) {
      if (startY > 270) {
        doc.addPage()
        startY = 20
      }

      doc.setFillColor(241, 245, 249)
      doc.roundedRect(14, startY - 5, 182, 9, 2, 2, 'F')
      doc.setFontSize(10)
      doc.setTextColor(36, 49, 72)
      doc.text(`${group.name} (${group.items.length})`, 17, startY + 1)
      doc.setTextColor(0, 0, 0)
      startY += 7

      if (!group.items.length) {
        doc.setFontSize(8)
        doc.setTextColor(120, 132, 149)
        doc.text('Nenhum material cadastrado neste ambiente.', 17, startY + 1)
        doc.setTextColor(0, 0, 0)
        startY += 10
        continue
      }

      autoTable(doc, {
        startY,
        head: [['Material', 'Categoria', 'Qtd.', 'Estado', 'Observações']],
        body: group.items.map((item) => [item.name, item.category, item.quantity, item.condition, item.observations || '']),
        margin: { left: 14, right: 14, bottom: 16 },
        styles: { fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
        headStyles: { fillColor: [37, 99, 235] },
        columnStyles: {
          0: { cellWidth: 54 },
          1: { cellWidth: 34 },
          2: { cellWidth: 14, halign: 'center' },
          3: { cellWidth: 24 },
          4: { cellWidth: 56 },
        },
        rowPageBreak: 'avoid',
      })
      startY = doc.lastAutoTable.finalY + 9
    }

    if (!groups.length) {
      doc.setFontSize(10)
      doc.text('Nenhum ambiente ou material cadastrado.', 14, 54)
    }

    const pageCount = doc.getNumberOfPages()
    for (let page = 1; page <= pageCount; page += 1) {
      doc.setPage(page)
      doc.setFontSize(8)
      doc.text(`${page} / ${pageCount}`, 196, 287, { align: 'right' })
    }
    return doc.output('blob')
  }

  const showPdfPreview = async (name, createPdf) => {
    setGeneratingReport(true)
    setReportError('')
    setExcelPreviewRows(null)
    try {
      const pdf = await createPdf()
      setPreviewName(name)
      setPreviewUrl(URL.createObjectURL(pdf))
    } catch (error) {
      setReportError(`Não foi possível preparar a pré-visualização: ${error.message}`)
    } finally {
      setGeneratingReport(false)
    }
  }

  const showExcelPreview = () => {
    setPreviewUrl('')
    setExcelPreviewRows(getExcelRows())
  }

  const closePreview = () => {
    setPreviewUrl('')
    setExcelPreviewRows(null)
  }

  return <>
    <PageHeader title="Relatórios" subtitle="Exporte os dados do levantamento em PDF ou Excel." />
    {reportError && <div className="feedback error" role="alert">{reportError}<button onClick={() => setReportError('')} aria-label="Fechar aviso"><X size={16} /></button></div>}
    <div className="report-grid">
      <article className="report-card card"><span className="report-icon pdf">PDF</span><h2>Relatório geral</h2><p>Inventário completo organizado por ambiente.</p><button className="secondary-button full" disabled={generatingReport} onClick={() => showPdfPreview('inventario-institucional.pdf', createGeneralPdf)}><Download size={18} />{generatingReport ? 'Preparando...' : 'Pré-visualizar PDF'}</button></article>
      <article className="report-card card"><span className="report-icon excel">XLS</span><h2>Planilha do inventário</h2><p>Dados completos para análise e consolidação.</p><button className="secondary-button full" disabled={generatingReport} onClick={showExcelPreview}><Download size={18} />Pré-visualizar planilha</button></article>
      <article className="report-card card"><span className="report-icon photo"><Camera size={22} /></span><h2>Relatório fotográfico</h2><p>Materiais com suas respectivas fotografias.</p><button className="secondary-button full" disabled={generatingReport} onClick={() => showPdfPreview('relatorio-fotografico-institucional.pdf', () => exportPhotographicReport(data))}><Download size={18} />{generatingReport ? 'Preparando...' : 'Pré-visualizar com fotos'}</button></article>
    </div>
    <section className="card summary-card"><h2>Resumo do levantamento</h2><div><span>Materiais registrados<strong>{visibleItems.length}</strong></span><span>Ambientes cadastrados<strong>{data.environments.length}</strong></span><span>Ambientes concluídos<strong>{data.environments.filter((item) => item.confirmed).length}</strong></span></div></section>
    {(previewUrl || excelPreviewRows !== null) && <Modal title={excelPreviewRows !== null ? 'Pré-visualização da planilha' : 'Pré-visualização do relatório'} onClose={closePreview} wide>
      {previewUrl
        ? <div className="report-preview"><iframe title={`Pré-visualização de ${previewName}`} src={previewUrl} /></div>
        : <div className="spreadsheet-preview"><table><thead><tr>{Object.keys(excelPreviewRows[0] || { Material: '', Ambiente: '', Categoria: '', Quantidade: '', Estado: '', Observacoes: '' }).map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{excelPreviewRows.map((row, index) => <tr key={`${row.Material}-${index}`}>{Object.values(row).map((value, cellIndex) => <td key={cellIndex}>{value || '—'}</td>)}</tr>)}</tbody></table>{!excelPreviewRows.length && <p className="empty-state">Ainda não há materiais para exportar.</p>}</div>}
      <div className="preview-actions"><button className="secondary-button" onClick={closePreview}>Fechar</button>{previewUrl ? <a className="primary-button" href={previewUrl} download={previewName}><Download size={17} />Baixar PDF</a> : <button className="primary-button" onClick={exportExcel}><Download size={17} />Baixar Excel</button>}</div>
    </Modal>}
  </>
}

function Configuracoes({ data, busy, onMutation }) {
  const [draft, setDraft] = useState(data.institution)
  const [categoryDraft, setCategoryDraft] = useState('')
  const [deletionPassword, setDeletionPassword] = useState('')
  const [passwordConfigured, setPasswordConfigured] = useState(false)
  const [passwordStatusError, setPasswordStatusError] = useState('')

  useEffect(() => {
    supabase.rpc('has_deletion_password').then(({ data: configured, error: statusError }) => {
      if (statusError) setPasswordStatusError(statusError.message)
      else setPasswordConfigured(configured)
    })
  }, [])

  const save = (event) => {
    event.preventDefault()
    onMutation(() => saveInstitution(draft), 'Configurações atualizadas.')
  }

  const addCategory = async (event) => {
    event.preventDefault()
    const saved = await onMutation(() => createCategory(categoryDraft), 'Categoria adicionada.')
    if (saved) setCategoryDraft('')
  }

  const updateDeletionPassword = async (event) => {
    event.preventDefault()
    if (deletionPassword.length < 8) return
    const saved = await onMutation(
      () => saveDeletionPassword(deletionPassword),
      'Senha padrão de exclusão atualizada.',
    )
    if (saved) {
      setDeletionPassword('')
      setPasswordConfigured(true)
      setPasswordStatusError('')
    }
  }

  return <>
    <PageHeader title="Configurações" subtitle="Dados institucionais e categorias do inventário." />
    <section className="card settings-card">
      <form className="form-grid two-columns" onSubmit={save}>
        <label className="span-two">Nome da instituição<input required value={draft.name || ''} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>Responsável pelo levantamento<input value={draft.responsible || ''} onChange={(event) => setDraft({ ...draft, responsible: event.target.value })} /></label>
        <label>Período<input value={draft.period || ''} onChange={(event) => setDraft({ ...draft, period: event.target.value })} /></label>
        <div className="form-actions span-two"><button className="primary-button" disabled={busy} type="submit">{busy ? 'Salvando...' : 'Salvar alterações'}</button></div>
      </form>
    </section>
    <section className="card category-settings">
      <div className="card-title"><div><h2>Categorias de materiais</h2><p>Organize os itens com categorias adequadas ao inventário.</p></div></div>
      <form className="category-add-form" onSubmit={addCategory}>
        <label htmlFor="new-category">Nova categoria</label>
        <div><input id="new-category" value={categoryDraft} onChange={(event) => setCategoryDraft(event.target.value)} placeholder="Ex.: Equipamentos audiovisuais" required /><button className="primary-button" disabled={busy} type="submit">Adicionar</button></div>
      </form>
      <div className="category-list">
        {data.categoryRows?.map((category) => {
          const itemCount = data.items.filter((item) => item.category === category.name).length
          return <div className="category-list-row" key={category.id}><span className="category-list-icon"><PackageCheck size={17} /></span><strong>{category.name}</strong><span>{itemCount} {itemCount === 1 ? 'material' : 'materiais'}</span></div>
        })}
        {!data.categoryRows?.length && <p className="empty-state">Nenhuma categoria cadastrada.</p>}
      </div>
    </section>
    <section className="card deletion-password-settings">
      <div className="card-title"><div><h2>Senha padrão para exclusões</h2><p>Protege o arquivamento de materiais e ambientes e libera o registro de auditoria.</p></div></div>
      {passwordStatusError && <p className="settings-inline-error">Não foi possível verificar a configuração: {passwordStatusError}</p>}
      <form className="form-grid two-columns" onSubmit={updateDeletionPassword}>
        <p className="span-two deletion-password-status">{passwordConfigured ? 'Senha configurada. Ao alterá-la, ela será substituída.' : 'Senha ainda não configurada. Defina uma para habilitar exclusões.'}</p>
        <label className="span-two">{passwordConfigured ? 'Nova senha padrão' : 'Criar senha padrão'}<input type="password" minLength={8} autoComplete="new-password" required value={deletionPassword} onChange={(event) => setDeletionPassword(event.target.value)} placeholder="Mínimo de 8 caracteres" /></label>
        <div className="form-actions span-two"><button className="primary-button" disabled={busy || deletionPassword.length < 8} type="submit">Salvar senha</button></div>
      </form>
    </section>
  </>
}

function Auditoria() {
  const [entries, setEntries] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    loadDeletionAudit()
      .then((rows) => { if (active) setEntries(rows) })
      .catch((loadError) => { if (active) setError(loadError.message) })
    return () => { active = false }
  }, [])

  return <>
    <PageHeader title="Auditoria de exclusões" subtitle="Histórico de materiais e ambientes arquivados, com o responsável e a data." />
    {error && <div className="feedback error" role="alert">Não foi possível carregar a auditoria: {error}</div>}
    <section className="card audit-card">
      {entries === null && !error && <p className="empty-state">Carregando histórico...</p>}
      {entries?.length > 0 && <div className="table-wrap"><table><thead><tr><th>Data e hora</th><th>Responsável</th><th>Ação</th><th>Registro</th><th>ID</th></tr></thead><tbody>
        {entries.map((entry) => <tr key={entry.id}><td>{new Date(entry.created_at).toLocaleString('pt-BR')}</td><td><strong>{entry.actor_name}</strong><span className="table-subtitle">Conta: {entry.actor_id}</span></td><td>{entry.action === 'archive' ? 'Arquivou' : entry.action}</td><td>{entry.target_name} <span className="audit-type">({entry.target_type === 'environment' ? 'Ambiente' : 'Material'})</span></td><td>{entry.target_id}</td></tr>)}
      </tbody></table></div>}
      {entries?.length === 0 && <p className="empty-state">Ainda não há exclusões registradas.</p>}
    </section>
  </>
}

function DeletionConfirmation({ target, profile, busy, onClose, onConfirm }) {
  const [actorName, setActorName] = useState('')
  const [password, setPassword] = useState('')

  const submit = (event) => {
    event.preventDefault()
    onConfirm({ actorName: actorName.trim(), password })
  }

  return <Modal title="Confirmar exclusão" onClose={onClose}>
    <form className="form-grid" onSubmit={submit}>
      <p className="deletion-confirmation-copy">Você está arquivando {target.type === 'material' ? 'o material' : 'o ambiente'} <strong>{target.name}</strong>. A ação será incluída na auditoria. Informe seu nome conforme cadastrado no perfil ({profile.name || 'sem nome cadastrado'}) e a senha padrão.</p>
      <label>Seu nome<input required autoComplete="name" value={actorName} onChange={(event) => setActorName(event.target.value)} placeholder="Nome cadastrado no perfil" /></label>
      <label>Senha padrão<input type="password" required autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button className="danger-button" disabled={busy || !profile.name} type="submit">{busy ? 'Excluindo...' : 'Confirmar exclusão'}</button></div>
    </form>
  </Modal>
}

function Modal({ title, onClose, children, wide = false, gallery = false }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className={wide ? 'modal preview-modal' : gallery ? 'modal gallery-modal' : 'modal'} role="dialog" aria-modal="true">
      <div className="modal-header"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={20} /></button></div>
      {children}
    </section>
  </div>
}

export default App
