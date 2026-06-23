import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const today = new Date().toISOString().slice(0, 10);
const currentYear = new Date().getFullYear();
const currentMonth = new Date().getMonth() + 1;
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

function apiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${apiBaseUrl}${normalizedPath}`;
}

function decodeToken(token) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(atob(payload).split("").map((c) =>
      `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join("")));
  } catch {
    return null;
  }
}

async function api(path, { token, method = "GET", body } = {}) {
  const response = await fetch(apiUrl(path), {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const type = response.headers.get("content-type") || "";
  const data = type.includes("json") ? await response.json() : await response.text();
  if (!response.ok) {
    const error = new Error(data?.message || data || `Erro HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function downloadFile(path, token) {
  const response = await fetch(apiUrl(path), {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    const type = response.headers.get("content-type") || "";
    const data = type.includes("json") ? await response.json() : await response.text();
    throw new Error(data?.message || data?.mensagem || data || `Erro HTTP ${response.status}`);
  }
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") || "";
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = disposition.match(/filename=\"?([^\";]+)\"?/i)?.[1];
  const fileName = encoded ? decodeURIComponent(encoded) : plain || "relatorio";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const roleLabels = {
  ROLE_ADMIN: "Administrador",
  ROLE_MOTORISTA: "Motorista",
  ROLE_ALUNO: "Aluno"
};

const reportTypeLabels = {
  RESUMO_MENSAL: "Resumo mensal",
  FREQUENCIA_ALUNOS: "Frequência dos alunos",
  PRESENCAS_DETALHADAS: "Presenças detalhadas",
  DESEMPENHO_ROTAS: "Desempenho das rotas",
  FREQUENCIA_PROPRIA: "Minha frequência"
};

function App() {
  const [token, setToken] = useState(() => localStorage.getItem("transporte_token") || "");
  const claims = useMemo(() => decodeToken(token), [token]);

  function login(newToken) {
    localStorage.setItem("transporte_token", newToken);
    setToken(newToken);
  }

  function logout() {
    localStorage.removeItem("transporte_token");
    setToken("");
  }

  if (!token || !claims || claims.exp * 1000 < Date.now()) {
    return <Login onLogin={login} />;
  }

  return <Shell token={token} claims={claims} onLogout={logout} />;
}

function Login({ onLogin }) {
  const [email, setEmail] = useState("admin@local.test");
  const [password, setPassword] = useState("admin123");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: { email, password }
      });
      onLogin(result.token);
    } catch (err) {
      setError(err.status === 401 ? "E-mail ou senha inválidos." : err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-hero">
        <div className="brand-mark">TE</div>
        <p className="eyebrow">Mobilidade acadêmica</p>
        <h1>Transporte escolar, organizado de ponta a ponta.</h1>
        <p>Cadastros, presença e relatórios em um painel simples para cada perfil.</p>
        <div className="route-line"><span /><span /><span /></div>
      </section>
      <section className="login-panel">
        <form className="login-card" onSubmit={submit}>
          <div>
            <p className="eyebrow">Bem-vindo</p>
            <h2>Entre na sua conta</h2>
            <p className="muted">Use as credenciais criadas pelo administrador.</p>
          </div>
          <Field label="E-mail">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </Field>
          <Field label="Senha">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
          {error && <Alert type="error">{error}</Alert>}
          <button className="button primary wide" disabled={loading}>
            {loading ? "Entrando..." : "Entrar"}
          </button>
          <div className="demo-credentials">
            <strong>Acesso local inicial</strong>
            <span>admin@local.test · admin123</span>
          </div>
        </form>
      </section>
    </main>
  );
}

function Shell({ token, claims, onLogout }) {
  const role = claims.role;
  const pages = role === "ROLE_ADMIN"
    ? [["dashboard", "Visão geral"], ["accounts", "Contas"], ["courses", "Cursos"], ["vehicles", "Veículos"], ["attendance", "Presenças"], ["monitor", "Monitoramento"], ["calendar", "Calendário"], ["reports", "Relatórios"], ["sync", "Sincronização"]]
    : role === "ROLE_MOTORISTA"
      ? [["dashboard", "Visão geral"], ["calendar", "Calendário"], ["reports", "Relatórios"], ["metrics", "Indicadores"], ["routes", "Rotas"]]
      : [["dashboard", "Minha área"], ["my-attendance", "Presença"], ["calendar", "Calendário"], ["my-frequency", "Frequência"]];
  const [page, setPage] = useState(pages[0][0]);
  const [toast, setToast] = useState(null);

  function notify(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  }

  let content;
  if (page === "dashboard") content = <Dashboard token={token} claims={claims} setPage={setPage} />;
  else if (page === "accounts") content = <Accounts token={token} notify={notify} />;
  else if (page === "courses") content = <Courses token={token} notify={notify} />;
  else if (page === "vehicles") content = <Vehicles token={token} notify={notify} />;
  else if (page === "attendance") content = <AdminAttendance token={token} notify={notify} />;
  else if (page === "monitor") content = <AttendanceMonitor token={token} notify={notify} />;
  else if (page === "calendar") content = <AcademicCalendar />;
  else if (page === "reports") content = <Reports token={token} notify={notify} />;
  else if (page === "sync") content = <Sync token={token} notify={notify} />;
  else if (page === "metrics") content = <Metrics token={token} />;
  else if (page === "routes") content = <Routes />;
  else if (page === "my-attendance") content = <StudentAttendance token={token} claims={claims} notify={notify} />;
  else content = <StudentFrequency token={token} notify={notify} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand"><div className="brand-mark small">TE</div><div><strong>Transporte</strong><span>Escolar</span></div></div>
        <nav>
          {pages.map(([id, label]) => (
            <button key={id} className={page === id ? "active" : ""} onClick={() => setPage(id)}>
              <span className="nav-dot" />{label}
            </button>
          ))}
        </nav>
        <div className="sidebar-user">
          <div className="avatar">{roleLabels[role]?.[0] || "U"}</div>
          <div><strong>{roleLabels[role]}</strong><span>ID {claims.profileId || claims.sub}</span></div>
          <button className="logout" onClick={onLogout} title="Sair">↗</button>
        </div>
      </aside>
      <section className="main-area">
        <header className="topbar">
          <div><p className="eyebrow">Painel de controle</p><h2>{pages.find(([id]) => id === page)?.[1]}</h2></div>
          <div className="status-pill"><span /> {apiBaseUrl ? "Conectado ao Azure" : "Ambiente local"}</div>
        </header>
        <main className="content">{content}</main>
      </section>
      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
    </div>
  );
}

function Dashboard({ token, claims, setPage }) {
  const role = claims.role;
  const [courses, setCourses] = useState([]);
  const [indicator, setIndicator] = useState(null);

  useEffect(() => {
    if (role !== "ROLE_MOTORISTA") {
      api("/api/v1/cursos", { token }).then(setCourses).catch(() => {});
    }
    if (role !== "ROLE_ALUNO") {
      api(`/api/indicadores/operacionais?ano=${currentYear}&mes=${currentMonth}`, { token }).then(setIndicator).catch(() => {});
    }
  }, [token, role]);

  if (role === "ROLE_ALUNO") {
    return (
      <>
        <Hero title="Sua viagem começa com uma confirmação." text="Confirme sua presença para ajudar a equipe a planejar o transporte do dia." action="Confirmar presença" onAction={() => setPage("my-attendance")} />
        <div className="card-grid two">
          <InfoCard kicker="Perfil" value={`#${claims.profileId}`} label="Identificador do aluno" />
          <InfoCard kicker="Acesso" value="Individual" label="Seus dados ficam protegidos por perfil" />
        </div>
      </>
    );
  }

  return (
    <>
      <Hero
        title={role === "ROLE_ADMIN" ? "Tudo pronto para administrar o transporte." : "Operação do transporte em um só lugar."}
        text={role === "ROLE_ADMIN" ? "Crie contas, acompanhe presenças e gere relatórios mensais." : "Acompanhe os indicadores e relatórios necessários para a operação."}
        action="Abrir relatórios"
        onAction={() => setPage("reports")}
      />
      <div className="card-grid four">
        <InfoCard kicker="Cursos" value={courses.length || "—"} label="cadastrados" />
        <InfoCard kicker="Presenças" value={indicator?.totalPresencasConfirmadas ?? "—"} label="confirmadas no mês" />
        <InfoCard kicker="Cancelamentos" value={indicator?.totalCancelamentos ?? "—"} label="no período" />
        <InfoCard kicker="Rotas" value={indicator?.totalRotasPeriodo ?? "—"} label="processadas" />
      </div>
    </>
  );
}

function Accounts({ token, notify }) {
  const [tab, setTab] = useState("aluno");
  const [users, setUsers] = useState([]);
  const [courses, setCourses] = useState([]);
  const [temporaryPassword, setTemporaryPassword] = useState(null);
  const empty = { name: "", email: "", password: "", matricula: "", telefone: "", rotaTransporte: "", cursoId: "", carteiraMotorista: "" };
  const [form, setForm] = useState(empty);

  const load = () => api("/api/auth/users", { token }).then(setUsers).catch(() => {});
  useEffect(() => {
    load();
    api("/api/v1/cursos", { token }).then(setCourses).catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    const path = tab === "aluno" ? "alunos" : tab === "motorista" ? "motoristas" : "admins";
    const course = courses.find((c) => String(c.id) === String(form.cursoId));
    const body = tab === "aluno"
      ? { ...form, cursoId: Number(form.cursoId), nomeCurso: course?.nome || "", faculdade: course?.faculdade || "" }
      : tab === "motorista"
        ? { name: form.name, email: form.email, password: form.password, carteiraMotorista: form.carteiraMotorista }
        : { name: form.name, email: form.email, password: form.password };
    try {
      await api(`/api/auth/users/${path}`, { token, method: "POST", body });
      notify(`${roleLabels[`ROLE_${tab.toUpperCase()}`] || "Conta"} criada com sucesso.`);
      setForm(empty);
      load();
    } catch (err) { notify(err.message, "error"); }
  }

  async function resetPassword(user) {
    try {
      const result = await api(`/api/auth/users/${user.id}/temporary-password`, {
        token,
        method: "POST"
      });
      setTemporaryPassword(result);
      notify("Senha temporária gerada.");
    } catch (err) { notify(err.message, "error"); }
  }

  async function copyTemporaryPassword() {
    await navigator.clipboard.writeText(temporaryPassword.temporaryPassword);
    notify("Senha copiada.");
  }

  return (
    <>
    <div className="split-layout">
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Novo acesso</p><h3>Criar conta</h3></div></div>
        <div className="tabs">
          {["aluno", "motorista", "admin"].map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{item}</button>)}
        </div>
        <form className="form-grid" onSubmit={submit}>
          <Input label="Nome" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
          <Input label="E-mail" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required />
          <Input label="Senha" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} required minLength={8} />
          {tab === "aluno" && <>
            <Input label="Matrícula" value={form.matricula} onChange={(v) => setForm({ ...form, matricula: v })} required />
            <Input label="Telefone" value={form.telefone} onChange={(v) => setForm({ ...form, telefone: v })} />
            <Input label="Rota" value={form.rotaTransporte} onChange={(v) => setForm({ ...form, rotaTransporte: v })} />
            <Field label="Curso"><select value={form.cursoId} onChange={(e) => setForm({ ...form, cursoId: e.target.value })} required><option value="">Selecione</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Field>
          </>}
          {tab === "motorista" && <Input label="Carteira de motorista" value={form.carteiraMotorista} onChange={(v) => setForm({ ...form, carteiraMotorista: v })} required />}
          <button className="button primary">Criar conta</button>
        </form>
      </Card>
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Diretório</p><h3>Contas cadastradas</h3></div><span className="count">{users.length}</span></div>
        <div className="list">{users.map((u) => <div className="list-row" key={u.id}><div className="avatar">{u.name?.[0]}</div><div className="grow"><strong>{u.name}</strong><span>{u.email}</span></div><div className="right"><Badge>{roleLabels[u.role]}</Badge><small>{u.profileId ? `Perfil #${u.profileId}` : "Sem perfil"}</small></div><button className="button password-button" onClick={() => resetPassword(u)}>Gerar senha</button></div>)}</div>
      </Card>
    </div>
    {temporaryPassword && (
      <div className="modal-backdrop" role="presentation">
        <section className="password-modal" role="dialog" aria-modal="true" aria-labelledby="temporary-password-title">
          <p className="eyebrow">Exibição única</p>
          <h3 id="temporary-password-title">Senha temporária gerada</h3>
          <p className="muted">Conta: <strong>{temporaryPassword.email}</strong></p>
          <div className="temporary-password">{temporaryPassword.temporaryPassword}</div>
          <p className="password-warning">Copie agora. Depois de fechar, esta senha não poderá ser consultada novamente.</p>
          <div className="modal-actions">
            <button className="button ghost" onClick={() => setTemporaryPassword(null)}>Fechar</button>
            <button className="button primary" onClick={copyTemporaryPassword}>Copiar senha</button>
          </div>
        </section>
      </div>
    )}
    </>
  );
}

function Courses({ token, notify }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ codigo: "", nome: "", descricao: "", faculdade: "", campus: "", cargaHoraria: 3200, periodo: "Noturno" });
  const load = () => api("/api/v1/cursos", { token }).then(setItems);
  useEffect(() => { load().catch(() => {}); }, []);
  async function submit(e) {
    e.preventDefault();
    try {
      await api("/api/v1/cursos", { token, method: "POST", body: { ...form, cargaHoraria: Number(form.cargaHoraria) } });
      notify("Curso criado.");
      setForm({ codigo: "", nome: "", descricao: "", faculdade: "", campus: "", cargaHoraria: 3200, periodo: "Noturno" });
      load();
    } catch (err) { notify(err.message, "error"); }
  }
  return <CrudPage title="Cursos" items={items} render={(c) => <><strong>{c.nome}</strong><span>{c.codigo} · {c.faculdade} · {c.periodo}</span></>}><form className="form-grid" onSubmit={submit}>{Object.entries(form).map(([key, value]) => <Input key={key} label={labelize(key)} type={key === "cargaHoraria" ? "number" : "text"} value={value} onChange={(v) => setForm({ ...form, [key]: v })} required={["codigo", "nome"].includes(key)} />)}<button className="button primary">Cadastrar curso</button></form></CrudPage>;
}

function Vehicles({ token, notify }) {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ placa: "", modelo: "", capacidade: 20 });
  const load = () => api("/admin/veiculos", { token }).then(setItems);
  useEffect(() => { load().catch(() => {}); }, []);
  async function submit(e) {
    e.preventDefault();
    try {
      await api("/admin/veiculos", { token, method: "POST", body: { ...form, capacidade: Number(form.capacidade) } });
      notify("Veículo cadastrado.");
      setForm({ placa: "", modelo: "", capacidade: 20 });
      load();
    } catch (err) { notify(err.message, "error"); }
  }
  return <CrudPage title="Veículos" items={items} render={(v) => <><strong>{v.placa}</strong><span>{v.modelo} · {v.capacidade} lugares</span></>}><form className="form-grid" onSubmit={submit}><Input label="Placa" value={form.placa} onChange={(v) => setForm({ ...form, placa: v })} required /><Input label="Modelo" value={form.modelo} onChange={(v) => setForm({ ...form, modelo: v })} required /><Input label="Capacidade" type="number" value={form.capacidade} onChange={(v) => setForm({ ...form, capacidade: v })} required /><button className="button primary">Cadastrar veículo</button></form></CrudPage>;
}

function StudentAttendance({ token, claims, notify }) {
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState("");
  const [date, setDate] = useState(today);
  const [status, setStatus] = useState("PRESENTE");
  const [items, setItems] = useState([]);
  const profileId = claims.profileId;
  const locationKey = `transporte_boarding_${profileId}`;
  const [boarding, setBoarding] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(locationKey)) || { address: "", latitude: "", longitude: "" };
    } catch {
      return { address: "", latitude: "", longitude: "" };
    }
  });
  const [locating, setLocating] = useState(false);
  useEffect(() => { api("/api/v1/cursos", { token }).then(setCourses).catch(() => {}); }, []);
  useEffect(() => { load(); }, []);

  function saveBoarding(next) {
    setBoarding(next);
    localStorage.setItem(locationKey, JSON.stringify(next));
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      notify("Seu navegador não oferece geolocalização.", "error");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        saveBoarding({
          ...boarding,
          latitude: coords.latitude.toFixed(6),
          longitude: coords.longitude.toFixed(6)
        });
        setLocating(false);
        notify("Localização de embarque atualizada.");
      },
      () => {
        setLocating(false);
        notify("Não foi possível obter sua localização.", "error");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
  async function load() {
    try { setItems(await api(`/api/v1/presencas/aluno/${profileId}/periodo?dataInicio=${date}&dataFim=${date}`, { token })); }
    catch (err) { notify(err.message, "error"); }
  }
  async function confirm(e) {
    e.preventDefault();
    try {
      await api(`/api/v1/presencas/aluno/${profileId}/curso/${courseId}/confirmar?data=${date}&status=${status}`, { token, method: "POST" });
      notify(status === "PRESENTE" ? "Presença confirmada." : "Situação registrada.");
      load();
    } catch (err) { notify(err.message, "error"); }
  }
  const mapsUrl = boarding.latitude && boarding.longitude
    ? `https://www.openstreetmap.org/?mlat=${boarding.latitude}&mlon=${boarding.longitude}#map=17/${boarding.latitude}/${boarding.longitude}`
    : "";
  return <div className="attendance-workspace">
    <Card>
      <p className="eyebrow">Planejamento diário</p>
      <h3>Confirmar presença</h3>
      <form className="form-grid" onSubmit={confirm}>
        <Field label="Curso"><select value={courseId} onChange={(e) => setCourseId(e.target.value)} required><option value="">Selecione</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Field>
        <Input label="Data" type="date" value={date} onChange={setDate} required />
        <Field label="Situação"><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="PRESENTE">Vou utilizar o transporte</option><option value="AUSENTE">Não utilizarei</option></select></Field>
        <button className="button primary">Registrar</button>
      </form>
    </Card>
    <Card>
      <div className="section-heading"><div><p className="eyebrow">Embarque</p><h3>Meu ponto de encontro</h3></div><Badge tone={boarding.latitude ? "green" : "amber"}>{boarding.latitude ? "Definido" : "Pendente"}</Badge></div>
      <div className="form-grid">
        <Input label="Endereço ou referência" value={boarding.address} onChange={(address) => saveBoarding({ ...boarding, address })} placeholder="Ex.: Rua Antônio da Veiga, 140" />
        <div className="coordinate-grid">
          <Input label="Latitude" value={boarding.latitude} onChange={(latitude) => saveBoarding({ ...boarding, latitude })} placeholder="-26.919400" />
          <Input label="Longitude" value={boarding.longitude} onChange={(longitude) => saveBoarding({ ...boarding, longitude })} placeholder="-49.066100" />
        </div>
        <div className="button-row">
          <button className="button ghost" type="button" onClick={useCurrentLocation} disabled={locating}>{locating ? "Localizando..." : "Usar localização atual"}</button>
          {mapsUrl && <a className="button link-button" href={mapsUrl} target="_blank" rel="noreferrer">Abrir no mapa</a>}
        </div>
        <p className="muted small-text">O ponto fica salvo neste navegador. O backend oficial ainda não possui campos de coordenadas na presença.</p>
      </div>
    </Card>
    <Card>
      <div className="section-heading"><div><p className="eyebrow">Consulta</p><h3>Presenças do dia</h3></div><button className="button ghost" onClick={load}>Atualizar</button></div>
      <AttendanceList items={items} />
    </Card>
  </div>;
}

function AdminAttendance({ token, notify }) {
  const [alunoId, setAlunoId] = useState("");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [items, setItems] = useState([]);
  async function load(e) {
    e?.preventDefault();
    try { setItems(await api(`/api/v1/presencas/aluno/${alunoId}/periodo?dataInicio=${start}&dataFim=${end}`, { token })); }
    catch (err) { notify(err.message, "error"); }
  }
  return <Card><div className="section-heading"><div><p className="eyebrow">Auditoria</p><h3>Consultar presenças</h3></div></div><form className="inline-form" onSubmit={load}><Input label="ID do perfil" type="number" value={alunoId} onChange={setAlunoId} required /><Input label="Início" type="date" value={start} onChange={setStart} /><Input label="Fim" type="date" value={end} onChange={setEnd} /><button className="button primary">Consultar</button></form><AttendanceList items={items} /></Card>;
}

function AttendanceMonitor({ token, notify }) {
  const [alunoId, setAlunoId] = useState("");
  const [date, setDate] = useState(today);
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);

  async function load(event) {
    event?.preventDefault();
    if (!alunoId) return;
    setLoading(true);
    try {
      const result = await api(`/api/v1/presencas/aluno/${alunoId}/periodo?dataInicio=${date}&dataFim=${date}`, { token });
      setItems(result);
      setSelected(result[0] || null);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  const confirmed = items.filter((item) => item.status === "PRESENTE").length;
  const absent = items.filter((item) => item.status === "AUSENTE" || item.status === "CANCELADO").length;
  return <div className="monitor-page">
    <Card>
      <div className="monitor-header">
        <div><p className="eyebrow">Operação diária</p><h3>Monitoramento de presença</h3><p className="muted">Consulte os registros oficiais de um aluno na data selecionada.</p></div>
        <form className="monitor-actions" onSubmit={load}>
          <Input label="ID do perfil" type="number" value={alunoId} onChange={setAlunoId} required />
          <Input label="Data" type="date" value={date} onChange={setDate} />
          <button className="button primary" disabled={loading}>{loading ? "Consultando..." : "Atualizar"}</button>
        </form>
      </div>
    </Card>
    <div className="monitor-stats">
      <InfoCard kicker="Registros" value={items.length} label="na data" />
      <InfoCard kicker="Confirmados" value={confirmed} label="utilizarão o transporte" />
      <InfoCard kicker="Ausências" value={absent} label="cancelados ou ausentes" />
      <InfoCard kicker="Van" value="—" label="telemetria não publicada" />
    </div>
    <div className="monitor-layout">
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Confirmações</p><h3>Registros encontrados</h3></div></div>
        <div className="student-list">{items.length ? items.map((item) => <button type="button" className={`student-item ${selected?.id === item.id ? "selected" : ""}`} key={item.id} onClick={() => setSelected(item)}><strong>{item.alunoNome || `Aluno #${item.alunoId}`}</strong><span>{item.cursoNome || `Curso #${item.cursoId}`}</span><Badge tone={item.status === "PRESENTE" ? "green" : "amber"}>{item.status}</Badge></button>) : <Empty text="Informe um perfil para consultar." />}</div>
      </Card>
      <Card>
        <p className="eyebrow">Detalhes</p>
        <h3>{selected ? selected.alunoNome || `Aluno #${selected.alunoId}` : "Selecione uma confirmação"}</h3>
        {selected ? <div className="detail-grid">
          <Detail label="Data" value={formatDate(selected.dataPresenca)} />
          <Detail label="Situação" value={selected.status} />
          <Detail label="Curso" value={selected.cursoNome || selected.cursoId} />
          <Detail label="Entrada" value={formatTime(selected.horaEntrada)} />
          <Detail label="Saída" value={formatTime(selected.horaSaida)} />
          <Detail label="Justificativa" value={selected.justificativa || "Não informada"} />
        </div> : <div className="tracking-placeholder"><div className="map-pin">⌖</div><p>O mapa e a localização da van dependem de endpoints que ainda não estão publicados pelo Gateway.</p></div>}
      </Card>
    </div>
  </div>;
}

const holidays2026 = {
  "2026-01-01": "Confraternização Universal",
  "2026-04-03": "Sexta-feira Santa",
  "2026-04-21": "Tiradentes",
  "2026-05-01": "Dia do Trabalho",
  "2026-09-07": "Independência do Brasil",
  "2026-10-12": "Nossa Senhora Aparecida",
  "2026-11-02": "Finados",
  "2026-11-15": "Proclamação da República",
  "2026-11-20": "Consciência Negra",
  "2026-12-25": "Natal"
};

function AcademicCalendar() {
  const [period, setPeriod] = useState(`${currentYear}-${String(currentMonth).padStart(2, "0")}`);
  const [year, month] = period.split("-").map(Number);
  const days = buildCalendar(year, month);
  const businessDays = days.filter((day) => day.current && day.business).length;
  const offDays = days.filter((day) => day.current && !day.business).length;

  function move(delta) {
    const next = new Date(year, month - 1 + delta, 1);
    setPeriod(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`);
  }

  function exportCalendar() {
    const lines = ["Data;Dia da semana;Dia útil;Descrição"];
    days.filter((day) => day.current).forEach((day) => lines.push(`${day.key};${day.weekday};${day.business ? "Sim" : "Não"};${day.holiday || ""}`));
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `calendario-${period}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return <div className="calendar-page">
    <Card>
      <div className="calendar-toolbar">
        <div><p className="eyebrow">Planejamento acadêmico</p><h3>Calendário de transporte</h3><p className="muted">Dias úteis, finais de semana e feriados nacionais de 2026.</p></div>
        <div className="calendar-actions"><Input label="Período" type="month" value={period} onChange={setPeriod} /><button className="button ghost" onClick={() => setPeriod(`${currentYear}-${String(currentMonth).padStart(2, "0")}`)}>Hoje</button><button className="button primary" onClick={exportCalendar}>Exportar CSV</button></div>
      </div>
    </Card>
    <div className="card-grid two calendar-summary">
      <InfoCard kicker="Dias úteis" value={businessDays} label="operação prevista" />
      <InfoCard kicker="Dias off" value={offDays} label="finais de semana e feriados" />
    </div>
    <Card>
      <div className="calendar-title"><button className="button ghost" onClick={() => move(-1)}>← Anterior</button><h3>{new Date(year, month - 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</h3><button className="button ghost" onClick={() => move(1)}>Próximo →</button></div>
      <div className="calendar-weekdays">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="calendar-grid">{days.map((day, index) => <div key={`${day.key}-${index}`} className={`calendar-day ${!day.current ? "other" : day.business ? "business" : day.holiday ? "holiday" : "off"} ${day.key === today ? "today" : ""}`} title={day.holiday || day.weekday}><strong>{day.date.getDate()}</strong>{day.holiday && <span>{day.holiday}</span>}</div>)}</div>
      <div className="calendar-legend"><span><i className="business" />Dia útil</span><span><i className="off" />Fim de semana</span><span><i className="holiday" />Feriado</span><span><i className="today" />Hoje</span></div>
    </Card>
  </div>;
}

function Reports({ token, notify }) {
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth);
  const [type, setType] = useState("RESUMO_MENSAL");
  const [report, setReport] = useState(null);
  const [history, setHistory] = useState([]);
  const [polling, setPolling] = useState(false);

  async function loadHistory() {
    try { setHistory(await api("/api/relatorios", { token })); }
    catch (err) { notify(err.message, "error"); }
  }
  async function requestReport() {
    try {
      const result = await api("/api/relatorios", {
        token,
        method: "POST",
        body: { tipo: type, ano: Number(year), mes: Number(month) }
      });
      setReport(result);
      notify("Relatório enviado para processamento.");
      loadHistory();
    } catch (err) { notify(err.message, "error"); }
  }
  async function check(id = report?.relatorioId) {
    if (!id) return;
    setPolling(true);
    try {
      const updated = await api(`/api/relatorios/${id}`, { token });
      setReport(updated);
      if (["CONCLUIDO", "ERRO"].includes(updated.status)) loadHistory();
    }
    catch (err) { notify(err.message, "error"); }
    finally { setPolling(false); }
  }
  async function download(id, format) {
    try { await downloadFile(`/api/relatorios/${id}/download?formato=${format}`, token); }
    catch (err) { notify(err.message, "error"); }
  }
  useEffect(() => { loadHistory(); }, []);
  useEffect(() => {
    if (!report?.relatorioId || ["CONCLUIDO", "ERRO"].includes(report.status)) return;
    const timer = setInterval(() => check(report.relatorioId), 2500);
    return () => clearInterval(timer);
  }, [report?.relatorioId, report?.status]);

  return <div className="report-layout">
    <Card>
      <p className="eyebrow">Processamento assíncrono</p>
      <h3>Gerar relatório</h3>
      <div className="report-form">
        <Field label="Tipo"><select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(reportTypeLabels).filter(([key]) => key !== "FREQUENCIA_PROPRIA").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Input label="Ano" type="number" value={year} onChange={setYear} />
        <Input label="Mês" type="number" min="1" max="12" value={month} onChange={setMonth} />
        <button className="button primary" onClick={requestReport}>Gerar relatório</button>
      </div>
      {report && <div className="job-box">
        <div><span>Status</span><Badge tone={report.status === "CONCLUIDO" ? "green" : report.status === "ERRO" ? "red" : "amber"}>{report.status}</Badge></div>
        <code>{report.relatorioId}</code>
        {report.status === "CONCLUIDO" ? <div className="download-actions"><button className="button ghost" onClick={() => download(report.relatorioId, "pdf")}>Baixar PDF</button><button className="button ghost" onClick={() => download(report.relatorioId, "csv")}>Baixar CSV</button></div> : <button className="button ghost" onClick={() => check()} disabled={polling}>{polling ? "Consultando..." : "Consultar agora"}</button>}
      </div>}
    </Card>
    {report?.tipo === "RESUMO_MENSAL" && report?.resultado && <div className="card-grid four"><InfoCard kicker="Confirmações" value={report.resultado.totalConfirmacoes} label="no mês" /><InfoCard kicker="Cancelamentos" value={report.resultado.totalCancelamentos} label="no mês" /><InfoCard kicker="Rotas" value={report.resultado.totalRotas} label="realizadas" /><InfoCard kicker="Média diária" value={`${report.resultado.mediaKmPorDia} km`} label="percorridos" /></div>}
    <Card>
      <div className="section-heading"><div><p className="eyebrow">Últimas solicitações</p><h3>Histórico</h3></div><button className="button ghost" onClick={loadHistory}>Atualizar</button></div>
      <div className="report-history">{history.length ? history.map((item) => <div className="report-row" key={item.relatorioId}>
        <div className="grow"><strong>{reportTypeLabels[item.tipo] || item.tipo}</strong><span>{String(item.mes).padStart(2, "0")}/{item.ano} · {new Date(item.criadoEm).toLocaleString("pt-BR")}</span></div>
        <Badge tone={item.status === "CONCLUIDO" ? "green" : item.status === "ERRO" ? "red" : "amber"}>{item.status}</Badge>
        <button className="button ghost" onClick={() => { setReport(item); check(item.relatorioId); }}>Abrir</button>
        <button className="button ghost" disabled={item.status !== "CONCLUIDO"} onClick={() => download(item.relatorioId, "pdf")}>PDF</button>
        <button className="button ghost" disabled={item.status !== "CONCLUIDO"} onClick={() => download(item.relatorioId, "csv")}>CSV</button>
      </div>) : <Empty text="Nenhum relatório solicitado." />}</div>
    </Card>
  </div>;
}

function Metrics({ token }) {
  const [data, setData] = useState(null);
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth);
  const load = () => api(`/api/indicadores/operacionais?ano=${year}&mes=${month}`, { token }).then(setData);
  useEffect(() => { load().catch(() => {}); }, []);
  return <><Card><div className="inline-form compact"><Input label="Ano" type="number" value={year} onChange={setYear} /><Input label="Mês" type="number" value={month} onChange={setMonth} /><button className="button primary" onClick={load}>Atualizar</button></div></Card><div className="card-grid four"><InfoCard kicker="Presenças" value={data?.totalPresencasConfirmadas ?? "—"} label="confirmadas" /><InfoCard kicker="Cancelamentos" value={data?.totalCancelamentos ?? "—"} label="registrados" /><InfoCard kicker="Rotas" value={data?.totalRotasPeriodo ?? "—"} label="no período" /><InfoCard kicker="Distância" value={`${data?.mediaKmPorDia ?? "—"} km`} label="média diária" /></div></>;
}

function StudentFrequency({ token, notify }) {
  const [data, setData] = useState(null);
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);
  async function load() {
    setError("");
    try { setData(await api(`/api/metricas/frequencia/me?ano=${year}&mes=${month}`, { token })); }
    catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!report?.relatorioId || ["CONCLUIDO", "ERRO"].includes(report.status)) return;
    const timer = setInterval(async () => {
      try { setReport(await api(`/api/relatorios/${report.relatorioId}`, { token })); }
      catch (err) { notify(err.message, "error"); }
    }, 2500);
    return () => clearInterval(timer);
  }, [report?.relatorioId, report?.status]);
  async function requestOwnReport() {
    try {
      setReport(await api("/api/relatorios", {
        token,
        method: "POST",
        body: { tipo: "FREQUENCIA_PROPRIA", ano: Number(year), mes: Number(month) }
      }));
      notify("Sua frequência foi enviada para processamento.");
    } catch (err) { notify(err.message, "error"); }
  }
  async function download(format) {
    try { await downloadFile(`/api/relatorios/${report.relatorioId}/download?formato=${format}`, token); }
    catch (err) { notify(err.message, "error"); }
  }
  const percent = Math.min(100, Number(data?.percentualFrequencia || 0));
  return <div className="report-layout"><div className="split-layout"><Card><p className="eyebrow">Período</p><h3>Minha frequência</h3><div className="inline-form compact"><Input label="Ano" type="number" value={year} onChange={setYear} /><Input label="Mês" type="number" value={month} onChange={setMonth} /><button className="button primary" onClick={load}>Consultar</button></div>{error && <Alert type="error">{error}</Alert>}<button className="button ghost report-request-button" onClick={requestOwnReport}>Preparar relatório para download</button>{report && <div className="job-box"><Badge tone={report.status === "CONCLUIDO" ? "green" : report.status === "ERRO" ? "red" : "amber"}>{report.status}</Badge>{report.status === "CONCLUIDO" && <div className="download-actions"><button className="button ghost" onClick={() => download("pdf")}>Baixar PDF</button><button className="button ghost" onClick={() => download("csv")}>Baixar CSV</button></div>}</div>}</Card><Card><div className="frequency"><div className="ring" style={{ "--percent": `${percent * 3.6}deg` }}><span>{percent}%</span></div><div><p className="eyebrow">{data?.nomeAluno || "Aluno"}</p><h3>{data?.diasConfirmados ?? 0} dias confirmados</h3><p className="muted">{data?.diasCancelados ?? 0} cancelamentos no período.</p></div></div></Card></div></div>;
}

function Sync({ token, notify }) {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [results, setResults] = useState([]);
  async function run(type) {
    const path = type === "alunos" ? "/api/sync/alunos" : `/api/sync/presencas?dataInicio=${start}&dataFim=${end}`;
    try {
      const result = await api(path, { token, method: "POST" });
      setResults((old) => [result, ...old]);
      notify(result.mensagem);
    } catch (err) { notify(err.message, "error"); }
  }
  return <div className="split-layout"><Card><p className="eyebrow">Carga manual</p><h3>Sincronizar serviços</h3><div className="form-grid"><button className="action-tile" onClick={() => run("alunos")}><strong>Sincronizar alunos</strong><span>Atualiza snapshots no serviço de relatórios.</span></button><div className="date-box"><Input label="Início" type="date" value={start} onChange={setStart} /><Input label="Fim" type="date" value={end} onChange={setEnd} /><button className="button primary" onClick={() => run("presencas")}>Sincronizar presenças</button></div></div></Card><Card><p className="eyebrow">Histórico da sessão</p><h3>Resultados</h3><div className="list">{results.length ? results.map((r, i) => <div className="list-row" key={i}><div className="status-icon">✓</div><div><strong>{r.operacao}</strong><span>{r.mensagem}</span></div></div>) : <Empty text="Nenhuma sincronização executada." />}</div></Card></div>;
}

function Routes() {
  return <Card><div className="empty-large"><div className="road-icon">↝</div><p className="eyebrow">Em preparação</p><h3>Serviço de rotas ainda não disponível</h3><p>A política de acesso para motorista e administrador já está preparada no Gateway.</p></div></Card>;
}

function buildCalendar(year, month) {
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const start = new Date(year, month - 1, 1 - firstWeekday);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
    const holiday = holidays2026[key];
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    return {
      date,
      key,
      holiday,
      current: date.getMonth() === month - 1,
      business: !weekend && !holiday,
      weekday: date.toLocaleDateString("pt-BR", { weekday: "long" })
    };
  });
}

function formatDate(value) {
  if (!value) return "—";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function formatTime(value) {
  if (!value) return "—";
  const match = String(value).match(/T(\d{2}:\d{2})/);
  return match?.[1] || String(value).slice(0, 5);
}

function CrudPage({ title, items, render, children }) {
  return <div className="split-layout"><Card><p className="eyebrow">Cadastro</p><h3>Novo {title.toLowerCase().slice(0, -1)}</h3>{children}</Card><Card><div className="section-heading"><div><p className="eyebrow">Registros</p><h3>{title}</h3></div><span className="count">{items.length}</span></div><div className="list">{items.length ? items.map((item) => <div className="list-row" key={item.id}><div className="status-icon">{item.id}</div><div>{render(item)}</div></div>) : <Empty text="Nenhum registro encontrado." />}</div></Card></div>;
}

function AttendanceList({ items }) {
  return <div className="list attendance-list">{items.length ? items.map((p) => <div className="list-row" key={p.id}><div className={`status-icon ${p.status === "PRESENTE" ? "green" : "amber"}`}>{p.status === "PRESENTE" ? "✓" : "·"}</div><div className="grow"><strong>{p.cursoNome}</strong><span>{p.dataPresenca} · {p.alunoNome}</span></div><Badge tone={p.status === "PRESENTE" ? "green" : "amber"}>{p.status}</Badge></div>) : <Empty text="Nenhuma presença carregada." />}</div>;
}

function Hero({ title, text, action, onAction }) {
  return <section className="hero"><div><p className="eyebrow light">Transporte escolar</p><h1>{title}</h1><p>{text}</p><button className="button light" onClick={onAction}>{action} →</button></div><div className="hero-graphic"><span className="bus">▰</span><div className="road"><i /><i /><i /></div></div></section>;
}

function Card({ children }) { return <section className="card">{children}</section>; }
function InfoCard({ kicker, value, label }) { return <Card><p className="eyebrow">{kicker}</p><div className="big-number">{value}</div><p className="muted">{label}</p></Card>; }
function Detail({ label, value }) { return <div className="detail-item"><span>{label}</span><strong>{value ?? "—"}</strong></div>; }
function Field({ label, children }) { return <label className="field"><span>{label}</span>{children}</label>; }
function Input({ label, onChange, ...props }) { return <Field label={label}><input {...props} onChange={(e) => onChange(e.target.value)} /></Field>; }
function Badge({ children, tone = "blue" }) { return <span className={`badge ${tone}`}>{children}</span>; }
function Alert({ children, type }) { return <div className={`alert ${type}`}>{children}</div>; }
function Empty({ text }) { return <div className="empty">{text}</div>; }
function labelize(value) { return value.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()); }

createRoot(document.getElementById("root")).render(<App />);
