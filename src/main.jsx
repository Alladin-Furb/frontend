import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as signalR from "@microsoft/signalr";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles.css";

const FURB = { lat: -26.9056, lng: -49.0779, nome: "FURB - Campus 1" };

// Placa brasileira: antiga (ABC1234) ou Mercosul (ABC1D23), sem hífen, maiúscula.
const PLACA_RE = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const normalizePlaca = (v) => (v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
const onlyDigits = (v) => (v || "").replace(/\D/g, "");
const formatCpf = (v) => {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
};
// Valida CNH (Carteira Nacional de Habilitação) pelo padrão nacional (11 dígitos + 2 verificadores).
function validateCNH(value) {
  const cnh = onlyDigits(value);
  if (cnh.length !== 11 || /^(\d)\1{10}$/.test(cnh)) return false;
  let v = 0, dsc = 0;
  for (let i = 0, j = 9; i < 9; i++, j--) v += Number(cnh[i]) * j;
  let dig1 = v % 11;
  if (dig1 >= 10) { dig1 = 0; dsc = 2; }
  v = 0;
  for (let i = 0, j = 1; i < 9; i++, j++) v += Number(cnh[i]) * j;
  const resto = v % 11;
  let dig2 = resto >= 10 ? 0 : resto - dsc;
  if (dig2 < 0) dig2 += 11;
  return dig1 === Number(cnh[9]) && dig2 === Number(cnh[10]);
}

const geocodeCache = new Map();
async function geocodeAddress(query) {
  const key = (query || "").trim().toLowerCase();
  if (!key) throw new Error("Informe um endereço.");
  if (geocodeCache.has(key)) return geocodeCache.get(key);
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Falha ao consultar o endereço.");
  const data = await response.json();
  if (!data.length) throw new Error("Endereço não encontrado.");
  const result = { lat: Number(data[0].lat), lng: Number(data[0].lon), label: data[0].display_name };
  geocodeCache.set(key, result);
  return result;
}

function mapDot(color, label) {
  return L.divIcon({
    className: "map-dot-wrap",
    html: `<span class="map-dot" style="background:${color}">${label ?? ""}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
}

function MapView({ center = FURB, zoom = 13, stops = [], van = null, vans = [], destino = null, origem = null, picked = null, onPick = null, height = 420 }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    if (mapRef.current || !containerRef.current) return;
    const map = L.map(containerRef.current).setView([center.lat, center.lng], zoom);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on("click", (e) => onPickRef.current && onPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 80);
    return () => { map.remove(); mapRef.current = null; layerRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const bounds = [];

    if (origem) {
      L.marker([origem.lat, origem.lng], { icon: mapDot("#0f766e", "S") }).addTo(layer).bindTooltip("Origem");
      bounds.push([origem.lat, origem.lng]);
    }
    stops.forEach((s, i) => {
      const color = s.confirmada ? "#16a34a" : "#2563eb";
      L.marker([s.lat, s.lng], { icon: mapDot(color, String((s.ordem ?? i) + 1)) })
        .addTo(layer)
        .bindTooltip(`${s.nome || "Parada"}${s.confirmada ? " ✓" : ""}`);
      bounds.push([s.lat, s.lng]);
    });
    if (destino) {
      L.marker([destino.lat, destino.lng], { icon: mapDot("#b91c1c", "★") }).addTo(layer).bindTooltip(destino.nome || "Destino");
      bounds.push([destino.lat, destino.lng]);
    }
    if (picked) {
      L.marker([picked.lat, picked.lng], { icon: mapDot("#7c3aed", "●") }).addTo(layer).bindTooltip("Seu ponto de embarque");
      bounds.push([picked.lat, picked.lng]);
    }
    if (van) {
      L.marker([van.lat, van.lng], { icon: mapDot("#f59e0b", "▮") }).addTo(layer).bindTooltip("Van");
      bounds.push([van.lat, van.lng]);
    }
    vans.forEach((v, i) => {
      if (v && v.lat != null) {
        L.marker([v.lat, v.lng], { icon: mapDot("#f59e0b", "▮") }).addTo(layer).bindTooltip(v.label || `Van ${i + 1}`);
        bounds.push([v.lat, v.lng]);
      }
    });

    const line = [];
    if (origem) line.push([origem.lat, origem.lng]);
    stops.forEach((s) => line.push([s.lat, s.lng]));
    if (destino) line.push([destino.lat, destino.lng]);
    if (line.length >= 2) {
      L.polyline(line, { color: "#2563eb", weight: 3, opacity: 0.55, dashArray: "6 8" }).addTo(layer);
    }

    if (bounds.length === 1) map.setView(bounds[0], 15);
    else if (bounds.length > 1) map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 });
  }, [JSON.stringify(stops), JSON.stringify(van), JSON.stringify(vans), JSON.stringify(destino), JSON.stringify(origem), JSON.stringify(picked)]);

  return <div ref={containerRef} className="leaflet-map" style={{ height }} />;
}

const today = new Date().toISOString().slice(0, 10);
const minTripDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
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
    const detail = data?.message || data?.mensagem || (typeof data === "string" ? data : null);
    const error = new Error(detail || `Erro HTTP ${response.status}`);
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

function firstName(claims) {
  const nome = (claims?.name || "").trim();
  if (nome) return nome.split(/\s+/)[0];
  return roleLabels[claims?.role] || "Usuário";
}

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
    ? [["dashboard", "Visão geral"], ["accounts", "Contas"], ["courses", "Viagens"], ["vehicles", "Veículos"], ["attendance", "Presenças"], ["calendar", "Calendário"], ["reports", "Relatórios"]]
    : role === "ROLE_MOTORISTA"
      ? [["dashboard", "Visão geral"], ["calendar", "Calendário"], ["reports", "Relatórios"], ["metrics", "Indicadores"], ["routes", "Rotas"]]
      : [["dashboard", "Minha área"], ["my-attendance", "Viagens"], ["calendar", "Calendário"], ["my-frequency", "Frequência"]];
  const [page, setPage] = useState(pages[0][0]);
  const [toast, setToast] = useState(null);

  function notify(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  }

  let content;
  if (page === "dashboard") content = <Dashboard token={token} claims={claims} setPage={setPage} />;
  else if (page === "accounts") content = <Accounts token={token} notify={notify} />;
  else if (page === "courses") content = <Courses token={token} claims={claims} notify={notify} />;
  else if (page === "vehicles") content = <Vehicles token={token} notify={notify} />;
  else if (page === "attendance") content = <AdminAttendance token={token} notify={notify} setPage={setPage} />;
  else if (page === "calendar") content = <AcademicCalendar />;
  else if (page === "reports") content = <Reports token={token} notify={notify} />;
  else if (page === "metrics") content = <Metrics token={token} />;
  else if (page === "routes") content = <RouteMonitor token={token} claims={claims} notify={notify} />;
  else if (page === "my-attendance") content = <StudentArea token={token} claims={claims} notify={notify} />;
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
          <div className="avatar">{(claims.name?.trim()?.[0] || roleLabels[role]?.[0] || "U").toUpperCase()}</div>
          <div><strong>{firstName(claims)}</strong><span>{roleLabels[role]}</span></div>
          <button className="logout" onClick={onLogout} title="Sair">↗</button>
        </div>
      </aside>
      <section className="main-area">
        <header className="topbar">
          <div><p className="eyebrow">Olá, {firstName(claims)}</p><h2>{pages.find(([id]) => id === page)?.[1]}</h2></div>
          <div className="status-pill"><span /> Gateway conectado</div>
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
      api("/api/v1/viagens", { token }).then(setCourses).catch(() => {});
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
          <InfoCard kicker="Olá" value={firstName(claims)} label="Bem-vindo à sua área" />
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
        <InfoCard kicker="Viagens" value={courses.length || "—"} label="cadastradas" />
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
  const [temporaryPassword, setTemporaryPassword] = useState(null);
  const empty = { name: "", email: "", password: "", matricula: "", cpf: "", telefone: "", carteiraMotorista: "" };
  const [form, setForm] = useState(empty);

  const load = () => api("/api/auth/users", { token }).then(setUsers).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  async function submit(e) {
    e.preventDefault();
    const path = tab === "aluno" ? "alunos" : tab === "motorista" ? "motoristas" : "admins";
    if (tab === "aluno" && onlyDigits(form.cpf).length !== 11) {
      notify("CPF deve conter 11 dígitos.", "error");
      return;
    }
    if (tab === "motorista" && !validateCNH(form.carteiraMotorista)) {
      notify("Número de CNH inválido.", "error");
      return;
    }
    const body = tab === "aluno"
      ? { name: form.name, email: form.email, password: form.password, matricula: form.matricula, cpf: onlyDigits(form.cpf), telefone: form.telefone }
      : tab === "motorista"
        ? { name: form.name, email: form.email, password: form.password, carteiraMotorista: onlyDigits(form.carteiraMotorista) }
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
            <Input label="CPF" value={form.cpf} onChange={(v) => setForm({ ...form, cpf: formatCpf(v) })} placeholder="000.000.000-00" inputMode="numeric" required />
            <Input label="Telefone" value={form.telefone} onChange={(v) => setForm({ ...form, telefone: v })} />
          </>}
          {tab === "motorista" && <Input label="Número da CNH" value={form.carteiraMotorista} onChange={(v) => setForm({ ...form, carteiraMotorista: onlyDigits(v).slice(0, 11) })} placeholder="00000000000" inputMode="numeric" required />}
          <button className="button primary">Criar conta</button>
        </form>
      </Card>
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Diretório</p><h3>Contas cadastradas</h3></div><span className="count">{users.length}</span></div>
        <div className="list">{users.map((u) => <div className="list-row" key={u.id}><div className="avatar">{u.name?.[0]}</div><div className="grow"><strong>{u.name}</strong><span>{u.email}</span></div><div className="right"><Badge>{roleLabels[u.role]}</Badge><small>{u.profileId ? "Perfil vinculado" : "Sem perfil"}</small></div><button className="button password-button" onClick={() => resetPassword(u)}>Gerar senha</button></div>)}</div>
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

function ConfirmDialog({ title, message, confirmLabel = "Confirmar", cancelLabel = "Voltar", tone = "primary", onConfirm, onCancel }) {
  return (
    <div className="modal-backdrop" role="presentation" onClick={onCancel}>
      <section className="password-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <p className="eyebrow">Confirmação</p>
        <h3 id="confirm-title">{title}</h3>
        <p className="muted">{message}</p>
        <div className="modal-actions">
          <button type="button" className="button ghost" onClick={onCancel}>{cancelLabel}</button>
          <button type="button" className={`button ${tone}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}

// Gerencia o ciclo de CRUD (toggle do card de cadastro, lista com editar/excluir
// e confirmações de ação) reaproveitado por Veículos e Viagens.
function CrudManager({ title, entityLabel, addLabel, items, emptyForm, toForm, renderFields, renderItem, validate, toBody, describe, createItem, updateItem, deleteItem, reload, notify, onOpen }) {
  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState(emptyForm);
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [confirm, setConfirm] = useState(null);

  function toggleAdd() {
    setEditId(null);
    setAddForm(emptyForm);
    setAdding((v) => !v);
  }

  async function submitCreate(e) {
    e.preventDefault();
    const err = validate(addForm, "create");
    if (err) { notify(err, "error"); return; }
    try {
      await createItem(toBody(addForm));
      notify(`${entityLabel} cadastrado(a) com sucesso.`);
      setAddForm(emptyForm);
      setAdding(false);
      reload();
    } catch (e2) { notify(e2.message, "error"); }
  }

  function startEdit(item) {
    setAdding(false);
    setConfirm(null);
    setEditId(item.id);
    setEditForm(toForm(item));
  }

  function requestSave(e) {
    e.preventDefault();
    const err = validate(editForm, "edit");
    if (err) { notify(err, "error"); return; }
    setConfirm({
      title: "Salvar alterações",
      message: `Deseja confirmar a edição de ${describe(editForm)}?`,
      confirmLabel: "Salvar alterações",
      tone: "primary",
      run: async () => {
        try {
          await updateItem(editId, toBody(editForm));
          notify(`${entityLabel} atualizado(a).`);
          setEditId(null);
          reload();
        } catch (e2) { notify(e2.message, "error"); }
      }
    });
  }

  function requestCancelEdit() {
    setConfirm({
      title: "Cancelar edição",
      message: "Deseja realmente cancelar? As alterações não salvas serão descartadas.",
      confirmLabel: "Descartar alterações",
      tone: "danger",
      run: () => setEditId(null)
    });
  }

  function requestDelete(item) {
    setConfirm({
      title: "Excluir registro",
      message: `Tem certeza que deseja excluir ${describe(item)}? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      tone: "danger",
      run: async () => {
        try {
          await deleteItem(item.id);
          notify(`${entityLabel} excluído(a).`);
          if (editId === item.id) setEditId(null);
          reload();
        } catch (e2) { notify(e2.message, "error"); }
      }
    });
  }

  async function confirmAction() {
    const run = confirm?.run;
    setConfirm(null);
    if (run) await run();
  }

  return (
    <Card>
      <div className="section-heading">
        <div><p className="eyebrow">Registros</p><h3>{title}</h3></div>
        <div className="section-heading-actions">
          <span className="count">{items.length}</span>
          <button type="button" className={`button ${adding ? "ghost" : "primary"}`} onClick={toggleAdd}>{adding ? "Fechar" : `+ ${addLabel}`}</button>
        </div>
      </div>

      {adding && (
        <div className="crud-form-card">
          <h4>{addLabel}</h4>
          <form className="form-grid" onSubmit={submitCreate}>
            {renderFields(addForm, setAddForm, "create")}
            <div className="button-row end">
              <button type="button" className="button ghost" onClick={() => setAdding(false)}>Cancelar</button>
              <button className="button primary">Cadastrar</button>
            </div>
          </form>
        </div>
      )}

      <div className="list">
        {items.length ? items.map((item) => (
          editId === item.id ? (
            <div className="crud-form-card" key={item.id}>
              <h4>Editar registro</h4>
              <form className="form-grid" onSubmit={requestSave}>
                {renderFields(editForm, setEditForm, "edit")}
                <div className="button-row end">
                  <button type="button" className="button ghost" onClick={requestCancelEdit}>Cancelar</button>
                  <button className="button primary">Confirmar</button>
                </div>
              </form>
            </div>
          ) : (
            <div className="list-row" key={item.id}>
              {onOpen
                ? <button type="button" className="list-row-open grow" onClick={() => onOpen(item)}>{renderItem(item)}</button>
                : <div className="grow">{renderItem(item)}</div>}
              <div className="row-actions">
                {onOpen && <button type="button" className="button ghost small" onClick={() => onOpen(item)}>Abrir</button>}
                <button type="button" className="button ghost small" onClick={() => startEdit(item)}>Editar</button>
                <button type="button" className="button danger small" onClick={() => requestDelete(item)}>Excluir</button>
              </div>
            </div>
          )
        )) : <Empty text="Nenhum registro encontrado." />}
      </div>

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          tone={confirm.tone}
          onConfirm={confirmAction}
          onCancel={() => setConfirm(null)}
        />
      )}
    </Card>
  );
}

function Courses({ token, claims, notify }) {
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const emptyForm = { nome: "", descricao: "", faculdade: "", campus: "", enderecoDestino: "", cidade: "", horarioPartida: "07:00", horarioRetorno: "18:00", dataInicio: minTripDate, dataFim: minTripDate, periodo: "Noturno" };
  const reload = () => api("/api/v1/viagens", { token }).then(setItems).catch(() => {});
  useEffect(() => { reload(); }, []);

  function renderFields(form, setForm, mode) {
    const set = (k) => (v) => setForm({ ...form, [k]: v });
    const minInicio = mode === "create" ? minTripDate : undefined;
    return (
      <>
        <Input label="Nome da viagem" value={form.nome} onChange={set("nome")} required />
        <Input label="Faculdade" value={form.faculdade} onChange={set("faculdade")} />
        <Input label="Campus" value={form.campus} onChange={set("campus")} />
        <Input label="Endereço de destino" value={form.enderecoDestino} onChange={set("enderecoDestino")} placeholder="Ex.: Rua São Paulo, 3250 - Itoupava Seca" required />
        <Input label="Cidade onde o serviço é oferecido" value={form.cidade} onChange={set("cidade")} placeholder="Ex.: Blumenau - SC" required />
        <Input label="Período" value={form.periodo} onChange={set("periodo")} />
        <Input label="Descrição" value={form.descricao} onChange={set("descricao")} />
        <div className="coordinate-grid">
          <Input label="Horário de partida" type="time" value={form.horarioPartida} onChange={set("horarioPartida")} required />
          <Input label="Horário de retorno" type="time" value={form.horarioRetorno} onChange={set("horarioRetorno")} required />
        </div>
        <div className="coordinate-grid">
          <Input label="Data início" type="date" min={minInicio} value={form.dataInicio} onChange={set("dataInicio")} required />
          <Input label="Data fim" type="date" min={form.dataInicio || minInicio} value={form.dataFim} onChange={set("dataFim")} required />
        </div>
        <p className="muted small-text">A primeira execução deve ser em no mínimo 14 dias. O endereço de destino e a cidade são usados pelo gen-route para classificar os alunos e gerar a melhor rota. Fins de semana são desconsiderados.</p>
      </>
    );
  }

  async function geocodeDestino(form) {
    if (!form.enderecoDestino?.trim()) return {};
    try {
      const geo = await geocodeAddress([form.enderecoDestino, form.cidade].filter(Boolean).join(", "));
      return { destinoLatitude: geo.lat, destinoLongitude: geo.lng };
    } catch {
      return {};
    }
  }

  if (selected) {
    const atual = items.find((c) => c.id === selected.id) || selected;
    return <ViagemDetail token={token} claims={claims} notify={notify} viagem={atual} onBack={() => { setSelected(null); reload(); }} />;
  }

  return (
    <CrudManager
      title="Viagens"
      entityLabel="Viagem"
      addLabel="Adicionar nova viagem"
      items={items}
      emptyForm={emptyForm}
      onOpen={(item) => setSelected(item)}
      toForm={(c) => ({ nome: c.nome || "", descricao: c.descricao || "", faculdade: c.faculdade || "", campus: c.campus || "", enderecoDestino: c.enderecoDestino || "", cidade: c.cidade || "", horarioPartida: c.horarioPartida || "07:00", horarioRetorno: c.horarioRetorno || "18:00", dataInicio: c.dataInicio || minTripDate, dataFim: c.dataFim || minTripDate, periodo: c.periodo || "Noturno" })}
      validate={(f, mode) => {
        if (!f.nome.trim()) return "Informe o nome da viagem.";
        if (!f.enderecoDestino.trim()) return "Informe o endereço de destino.";
        if (!f.cidade.trim()) return "Informe a cidade onde o serviço é oferecido.";
        if (mode === "create" && f.dataInicio < minTripDate) return "A viagem deve ser criada com no mínimo 14 dias de antecedência da primeira execução.";
        if (f.dataFim < f.dataInicio) return "A data fim não pode ser anterior à data início.";
        return null;
      }}
      toBody={(f) => ({ ...f })}
      describe={(c) => `a viagem "${c.nome || "sem nome"}"`}
      renderItem={(c) => <><strong>{c.nome}</strong><span>{[c.codigo, c.cidade, c.periodo].filter(Boolean).join(" · ")} · {c.dataInicio || "?"} a {c.dataFim || "?"} · {(c.dias || []).length} dia(s) úteis</span></>}
      renderFields={renderFields}
      createItem={async (body) => api("/api/v1/viagens", { token, method: "POST", body: { ...body, ...(await geocodeDestino(body)) } })}
      updateItem={async (id, body) => api(`/api/v1/viagens/${id}`, { token, method: "PUT", body: { ...body, ...(await geocodeDestino(body)) } })}
      deleteItem={(id) => api(`/api/v1/viagens/${id}`, { token, method: "DELETE" })}
      reload={reload}
      notify={notify}
    />
  );
}

// Detalhe da viagem (admin): dados de cadastro, confirmados/pendentes, geração
// de rota (frota automática) e monitoramento embarcado em tempo real.
function ViagemDetail({ token, claims, notify, viagem, onBack }) {
  const dia = viagem.dataInicio || today;
  const [presencas, setPresencas] = useState([]);
  const [rotas, setRotas] = useState([]);
  const [gerando, setGerando] = useState(false);
  const [showMonitor, setShowMonitor] = useState(false);

  const loadPresencas = () => api(`/api/v1/presencas/curso/${viagem.id}/periodo?dataInicio=${dia}&dataFim=${dia}`, { token }).then((d) => setPresencas(Array.isArray(d) ? d : [])).catch(() => setPresencas([]));
  const loadRotas = () => api(`/api/rotas/viagem/${viagem.id}/rotas?data=${dia}`, { token }).then((d) => setRotas(Array.isArray(d) ? d : [])).catch(() => setRotas([]));
  useEffect(() => { loadPresencas(); loadRotas(); }, [viagem.id]);

  const confirmados = presencas.filter((p) => p.status === "PRESENTE" || p.status === "ATRASADO");
  const pendentes = presencas.filter((p) => p.status === "PENDENTE");
  const temRota = rotas.length > 0;

  async function gerarRota() {
    if (confirmados.length + pendentes.length === 0) {
      notify(`Nenhum aluno confirmou esta viagem para ${formatDate(dia)}. Peça aos alunos para ingressar na viagem (definindo o ponto de embarque) antes de gerar a rota.`, "error");
      return;
    }
    setGerando(true);
    try {
      let destino = { lat: FURB.lat, lng: FURB.lng, nome: viagem.enderecoDestino || FURB.nome };
      if (viagem.destinoLatitude != null && viagem.destinoLongitude != null) {
        destino = { lat: viagem.destinoLatitude, lng: viagem.destinoLongitude, nome: viagem.enderecoDestino || FURB.nome };
      } else if (viagem.enderecoDestino) {
        try {
          const geo = await geocodeAddress([viagem.enderecoDestino, viagem.cidade].filter(Boolean).join(", "));
          destino = { lat: geo.lat, lng: geo.lng, nome: viagem.enderecoDestino };
        } catch {
          notify("Não foi possível localizar o endereço de destino; usando FURB como destino.", "error");
        }
      }
      const result = await api("/api/rotas/gerar-viagem", {
        token,
        method: "POST",
        body: { cursoId: viagem.id, data: dia, origemLatitude: FURB.lat, origemLongitude: FURB.lng, destinoLatitude: destino.lat, destinoLongitude: destino.lng, destinoNome: destino.nome }
      });
      const lista = Array.isArray(result) ? result : [];
      setRotas(lista);
      setShowMonitor(true);
      notify(`${lista.length} rota(s) gerada(s) para a viagem.`);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setGerando(false);
    }
  }

  return <div className="viagem-detail">
    <div className="detail-topbar">
      <button className="button ghost" type="button" onClick={onBack}>← Voltar para viagens</button>
      {temRota && <span className="status-pill"><span /> Rota gerada</span>}
    </div>
    <Card>
      <div className="section-heading"><div><p className="eyebrow">Viagem</p><h3>{viagem.nome}</h3></div><Badge tone="blue">{viagem.codigo}</Badge></div>
      <div className="detail-grid">
        <Detail label="Faculdade" value={viagem.faculdade || "—"} />
        <Detail label="Campus" value={viagem.campus || "—"} />
        <Detail label="Período" value={viagem.periodo || "—"} />
        <Detail label="Destino" value={viagem.enderecoDestino || "—"} />
        <Detail label="Cidade" value={viagem.cidade || "—"} />
        <Detail label="Partida / Retorno" value={`${viagem.horarioPartida || "—"} · ${viagem.horarioRetorno || "—"}`} />
        <Detail label="Execução" value={viagem.dataInicio ? `${formatDate(viagem.dataInicio)} a ${formatDate(viagem.dataFim)}` : "—"} />
        <Detail label="Dias úteis" value={`${(viagem.dias || []).length}`} />
      </div>
      <div className="button-row" style={{ marginTop: 18 }}>
        {temRota
          ? <>
              <button className="button primary" type="button" onClick={() => setShowMonitor((v) => !v)}>{showMonitor ? "Ocultar acompanhamento" : "Acessar acompanhamento"}</button>
              <button className="button ghost" type="button" onClick={gerarRota} disabled={gerando}>{gerando ? "Gerando..." : "Regerar rota"}</button>
            </>
          : <button className="button primary" type="button" onClick={gerarRota} disabled={gerando}>{gerando ? "Gerando rota..." : "Gerar rota"}</button>}
        <button className="button ghost" type="button" onClick={() => { loadPresencas(); loadRotas(); }}>Atualizar</button>
      </div>
      <p className="muted small-text" style={{ marginTop: 10 }}>A rota usa os alunos confirmados de {formatDate(dia)} e aloca a frota cadastrada por capacidade e proximidade.</p>
    </Card>

    <div className="split-layout">
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Presença confirmada</p><h3>Confirmados</h3></div><span className="count">{confirmados.length}</span></div>
        <div className="list">{confirmados.length ? confirmados.map((p) => <div className="list-row" key={p.id}><div className="status-icon green">✓</div><div className="grow"><strong>{p.alunoNome}</strong><span>{p.alunoMatricula || "—"}</span></div><Badge tone="green">{p.status}</Badge></div>) : <Empty text="Nenhum aluno confirmado ainda." />}</div>
      </Card>
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Aguardando confirmação</p><h3>Pendentes</h3></div><span className="count">{pendentes.length}</span></div>
        <div className="list">{pendentes.length ? pendentes.map((p) => <div className="list-row" key={p.id}><div className="status-icon amber">·</div><div className="grow"><strong>{p.alunoNome}</strong><span>{p.alunoMatricula || "—"}</span></div><Badge tone="amber">{p.status}</Badge></div>) : <Empty text="Ninguém pendente." />}</div>
      </Card>
    </div>

    {showMonitor && temRota && <RouteMonitorPanel token={token} claims={claims} notify={notify} viagem={viagem} rotas={rotas} dia={dia} />}
  </div>;
}

// Monitoramento embarcado: assina as rotas geradas da viagem por SignalR e
// mostra paradas, vans e embarques em tempo real (sem campos de viagem/placa).
function RouteMonitorPanel({ token, claims, notify, viagem, rotas: rotasInit, dia }) {
  const [rotas, setRotas] = useState(rotasInit);
  const [vans, setVans] = useState({});
  const [conn, setConn] = useState("desconectado");
  useEffect(() => { setRotas(rotasInit); }, [rotasInit]);

  const ids = rotas.map((r) => r.id).join(",");
  useEffect(() => {
    if (!rotas.length) return;
    let cancelled = false;
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(apiUrl("/api/rotas/hub"), { accessTokenFactory: () => token })
      .withAutomaticReconnect()
      .build();

    connection.on("RotaAtualizada", (payload) => { if (payload?.id) setRotas((rs) => rs.map((r) => (r.id === payload.id ? payload : r))); });
    connection.on("PosicaoVan", (p) => { if (p?.rotaId) setVans((v) => ({ ...v, [p.rotaId]: { lat: p.latitude, lng: p.longitude } })); });
    connection.on("EmbarqueConfirmado", (parada) => { setRotas((rs) => rs.map((r) => ({ ...r, paradas: (r.paradas || []).map((x) => (x.alunoId === parada.alunoId ? { ...x, confirmada: true, confirmadaEm: parada.confirmadaEm } : x)) }))); });
    connection.onreconnecting(() => setConn("reconectando"));
    connection.onreconnected(() => { setConn("conectado"); rotas.forEach((r) => connection.invoke("SubscreverRota", r.id).catch(() => {})); });
    connection.onclose(() => { if (!cancelled) setConn("desconectado"); });

    setConn("conectando");
    connection.start()
      .then(async () => { if (cancelled) return; setConn("conectado"); for (const r of rotas) { try { await connection.invoke("SubscreverRota", r.id); } catch {} } })
      .catch(() => { if (!cancelled) setConn("erro"); });

    return () => { cancelled = true; connection.stop().catch(() => {}); };
  }, [ids]);

  const stops = rotas.flatMap((r) => (r.paradas || []).map((p) => ({ lat: p.latitude, lng: p.longitude, ordem: p.ordem, nome: p.nome, confirmada: p.confirmada })));
  const vanList = Object.values(vans).map((v, i) => ({ ...v, label: `Van ${i + 1}` }));
  const destino = rotas[0] ? { lat: rotas[0].destinoLatitude, lng: rotas[0].destinoLongitude, nome: rotas[0].destinoNome } : null;
  const origem = { lat: FURB.lat, lng: FURB.lng };
  const embarcados = stops.filter((s) => s.confirmada).length;
  const connTone = conn === "conectado" ? "green" : conn === "erro" ? "red" : "amber";

  return <>
    <div className="monitor-stats">
      <InfoCard kicker="Rotas" value={rotas.length} label="veículos alocados" />
      <InfoCard kicker="Alunos" value={stops.length} label="paradas no total" />
      <InfoCard kicker="Embarcados" value={embarcados} label="confirmaram a bordo" />
      <InfoCard kicker="Conexão" value={<Badge tone={connTone}>{conn}</Badge>} label="canal em tempo real" />
    </div>
    <div className="monitor-layout">
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Mapa</p><h3>Acompanhamento · {formatDate(dia)}</h3></div></div>
        <MapView center={origem} stops={stops} vans={vanList} destino={destino} origem={origem} height={460} />
      </Card>
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Rotas</p><h3>Veículos e paradas</h3></div></div>
        <div className="student-list">
          {rotas.length ? rotas.map((r, ri) => <div key={r.id}>
            <div className="route-head"><strong>Rota {ri + 1}</strong><span>{(r.paradas || []).length} parada(s) · {(r.distanciaTotalMetros / 1000).toFixed(1)} km</span></div>
            {(r.paradas || []).map((p, i) => <div className={`student-item ${p.confirmada ? "selected" : ""}`} key={p.id}><strong>{(p.ordem ?? i) + 1}. {p.nome || "Parada"}</strong><span>{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</span><Badge tone={p.confirmada ? "green" : "amber"}>{p.confirmada ? "A bordo" : "Aguardando"}</Badge></div>)}
          </div>) : <Empty text="Nenhuma rota gerada." />}
        </div>
      </Card>
    </div>
  </>;
}

function Vehicles({ token, notify }) {
  const [items, setItems] = useState([]);
  const emptyForm = { placa: "", marca: "", modelo: "", capacidade: 20 };
  const reload = () => api("/admin/veiculos", { token }).then(setItems).catch(() => {});
  useEffect(() => { reload(); }, []);

  function renderFields(form, setForm) {
    const placaOk = PLACA_RE.test(form.placa);
    const capacidadeOk = Number(form.capacidade) >= 10;
    return (
      <>
        <Input label="Placa" value={form.placa} onChange={(v) => setForm({ ...form, placa: normalizePlaca(v) })} placeholder="ABC1D23" required />
        {form.placa && !placaOk && <p className="muted small-text validation-error">Formato inválido (ex.: ABC1234 ou ABC1D23).</p>}
        <Input label="Marca" value={form.marca} onChange={(v) => setForm({ ...form, marca: v })} placeholder="Ex.: Mercedes-Benz" required />
        <Input label="Modelo" value={form.modelo} onChange={(v) => setForm({ ...form, modelo: v })} required />
        <Input label="Capacidade (mín. 10)" type="number" min={10} step={1} value={form.capacidade} onChange={(v) => setForm({ ...form, capacidade: v })} required />
        {!capacidadeOk && <p className="muted small-text validation-error">Capacidade mínima é de 10 lugares.</p>}
      </>
    );
  }

  return (
    <CrudManager
      title="Veículos"
      entityLabel="Veículo"
      addLabel="Adicionar novo veículo"
      items={items}
      emptyForm={emptyForm}
      toForm={(v) => ({ placa: v.placa || "", marca: v.marca || "", modelo: v.modelo || "", capacidade: v.capacidade ?? 20 })}
      validate={(f) => {
        if (!PLACA_RE.test(f.placa)) return "Placa inválida. Use ABC1234 ou ABC1D23 (Mercosul).";
        if (Number(f.capacidade) < 10) return "Capacidade mínima é de 10 lugares.";
        return null;
      }}
      toBody={(f) => ({ placa: f.placa, marca: f.marca, modelo: f.modelo, capacidade: Number(f.capacidade) })}
      describe={(v) => `o veículo ${v.placa || "sem placa"}`}
      renderItem={(v) => <><strong>{v.placa}</strong><span>{[v.marca, v.modelo].filter(Boolean).join(" ")} · {v.capacidade} lugares</span></>}
      renderFields={renderFields}
      createItem={(body) => api("/admin/veiculos", { token, method: "POST", body })}
      updateItem={(id, body) => api(`/veiculos/${id}`, { token, method: "PUT", body })}
      deleteItem={(id) => api(`/veiculos/${id}`, { token, method: "DELETE" })}
      reload={reload}
      notify={notify}
    />
  );
}

function StudentAttendance({ token, claims, notify }) {
  const profileId = claims.profileId;
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState("");
  const [date, setDate] = useState(today);
  const [items, setItems] = useState([]);
  const [point, setPoint] = useState(null); // { lat, lng }
  const [address, setAddress] = useState("");
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [details, setDetails] = useState(null);
  const viagem = courses.find((c) => String(c.id) === String(courseId)) || null;

  useEffect(() => { api("/api/v1/viagens", { token }).then(setCourses).catch(() => {}); }, []);
  useEffect(() => {
    setDetails(null);
    if (!courseId) return;
    const v = courses.find((c) => String(c.id) === String(courseId));
    const dia = v?.dataInicio || date;
    let cancelled = false;
    (async () => {
      try {
        const rota = await api(`/api/rotas/viagem/${courseId}?data=${dia}`, { token });
        let veiculo = null;
        if (rota?.veiculoId) { try { veiculo = await api(`/veiculos/${rota.veiculoId}`, { token }); } catch {} }
        if (!cancelled) setDetails({ rota, veiculo });
      } catch {
        if (!cancelled) setDetails({ rota: null, veiculo: null });
      }
    })();
    return () => { cancelled = true; };
  }, [courseId]);
  useEffect(() => { loadBoarding(); }, []);
  useEffect(() => { loadPresencas(); }, [date]);

  async function loadBoarding() {
    try {
      const ponto = await api(`/api/rotas/ponto-embarque/${profileId}`, { token });
      if (ponto && ponto.latitude != null) {
        setPoint({ lat: ponto.latitude, lng: ponto.longitude });
        setAddress(ponto.endereco || "");
      }
    } catch (err) {
      if (err.status && err.status !== 404) notify(err.message, "error");
    }
  }

  async function loadPresencas() {
    try {
      setItems(await api(`/api/v1/presencas/aluno/${profileId}/periodo?dataInicio=${date}&dataFim=${date}`, { token }));
    } catch (err) {
      notify(err.message, "error");
    }
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) { notify("Seu navegador não oferece geolocalização.", "error"); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPoint({ lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) });
        setLocating(false);
        notify("Ponto de embarque definido pela sua localização.");
      },
      () => { setLocating(false); notify("Não foi possível obter sua localização.", "error"); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function searchAddress() {
    if (!address.trim()) { notify("Informe um endereço para localizar.", "error"); return; }
    setSearching(true);
    try {
      const result = await geocodeAddress(address);
      setPoint({ lat: Number(result.lat.toFixed(6)), lng: Number(result.lng.toFixed(6)) });
      notify("Endereço localizado no mapa.");
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSearching(false);
    }
  }

  async function savePoint() {
    if (!point) throw new Error("Defina seu ponto de embarque no mapa.");
    const aluno = courses.find((c) => String(c.id) === String(courseId));
    await api("/api/rotas/ponto-embarque", {
      token,
      method: "PUT",
      body: {
        alunoId: profileId,
        nome: claims.name || null,
        latitude: point.lat,
        longitude: point.lng,
        endereco: address || null
      }
    });
    return aluno;
  }

  async function confirmTrip() {
    if (!courseId) { notify("Selecione a viagem.", "error"); return; }
    if (!point) { notify("Defina seu ponto de embarque no mapa.", "error"); return; }
    setSaving(true);
    try {
      await savePoint();
      await api(`/api/v1/presencas/aluno/${profileId}/curso/${courseId}/confirmar?data=${date}&status=PENDENTE`, { token, method: "POST" });
      notify("Viagem confirmada! O motorista verá seu ponto de embarque na rota.");
      loadPresencas();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function skipTrip() {
    if (!courseId) { notify("Selecione a viagem.", "error"); return; }
    setSaving(true);
    try {
      await api(`/api/v1/presencas/aluno/${profileId}/curso/${courseId}/confirmar?data=${date}&status=AUSENTE`, { token, method: "POST" });
      notify("Tudo certo, registramos que você não viajará neste dia.");
      loadPresencas();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setSaving(false);
    }
  }

  return <div className="attendance-workspace">
    <Card>
      <p className="eyebrow">Minha viagem</p>
      <h3>Confirmar viagem do dia</h3>
      <p className="muted">Escolha a viagem, a data e marque seu ponto de embarque. Ao chamar a van, o motorista incluirá você na rota.</p>
      <div className="form-grid">
        <Field label="Viagem"><select value={courseId} onChange={(e) => { setCourseId(e.target.value); const v = courses.find((c) => String(c.id) === e.target.value); if (v?.dataInicio) setDate(v.dataInicio); }} required><option value="">Selecione</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Field>
        <Input label="Data" type="date" value={date} onChange={setDate} required />
      </div>
      <div className="button-row">
        <button className="button primary" type="button" onClick={confirmTrip} disabled={saving}>{saving ? "Enviando..." : "Confirmar viagem / Chamar van"}</button>
        <button className="button ghost" type="button" onClick={skipTrip} disabled={saving}>Não vou hoje</button>
      </div>
    </Card>
    {viagem && <Card>
      <div className="section-heading"><div><p className="eyebrow">Detalhes da viagem</p><h3>{viagem.nome}</h3></div><Badge tone="blue">{viagem.codigo}</Badge></div>
      <div className="detail-grid">
        <Detail label="Partida" value={viagem.horarioPartida || "—"} />
        <Detail label="Retorno" value={viagem.horarioRetorno || "—"} />
        <Detail label="Período" value={viagem.dataInicio ? `${formatDate(viagem.dataInicio)} a ${formatDate(viagem.dataFim)}` : "—"} />
        <Detail label="Motorista" value={"A definir"} />
        <Detail label="Veículo" value={details?.veiculo ? `${details.veiculo.marca || ""} ${details.veiculo.modelo || ""}`.trim() || "—" : "—"} />
        <Detail label="Placa" value={details?.veiculo?.placa || "—"} />
        <Detail label="Lugares" value={details?.veiculo ? `${details.veiculo.capacidade} passageiros` : "—"} />
        <Detail label="Paradas" value={details?.rota ? `${details.rota.paradas.length}` : "rota não gerada"} />
      </div>
      <div className="section-heading"><div><p className="eyebrow">Dias</p><h4>Dias da viagem (sem fins de semana)</h4></div></div>
      {(viagem.dias || []).length ? <div className="chips">{viagem.dias.map((d) => <span key={d} className="chip">{formatDate(d)}</span>)}</div> : <Empty text="Sem dias definidos." />}
      {details?.rota && details.rota.paradas.length > 0 && <>
        <div className="section-heading"><div><p className="eyebrow">Trajeto</p><h4>Pontos de parada</h4></div></div>
        <div className="student-list">{details.rota.paradas.map((p, i) => <div className="student-item" key={p.id}><strong>{(p.ordem ?? i) + 1}. {p.nome || "Parada"}</strong><span>{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</span><Badge tone={p.confirmada ? "green" : "amber"}>{p.confirmada ? "A bordo" : "Aguardando"}</Badge></div>)}</div>
      </>}
    </Card>}
    <Card>
      <div className="section-heading"><div><p className="eyebrow">Embarque</p><h3>Meu ponto de encontro</h3></div><Badge tone={point ? "green" : "amber"}>{point ? "Definido" : "Pendente"}</Badge></div>
      <div className="form-grid">
        <Input label="Endereço ou referência" value={address} onChange={setAddress} placeholder="Ex.: Rua Antônio da Veiga, 140 - Blumenau" />
        <div className="button-row">
          <button className="button ghost" type="button" onClick={searchAddress} disabled={searching}>{searching ? "Buscando..." : "Localizar endereço"}</button>
          <button className="button ghost" type="button" onClick={useCurrentLocation} disabled={locating}>{locating ? "Localizando..." : "Usar localização atual"}</button>
        </div>
        <p className="muted small-text">Clique no mapa para ajustar com precisão o local onde a van deve te buscar.</p>
      </div>
      <MapView center={point || FURB} picked={point} onPick={setPoint} height={360} />
    </Card>
    <Card>
      <div className="section-heading"><div><p className="eyebrow">Consulta</p><h3>Minhas confirmações do dia</h3></div><button className="button ghost" onClick={loadPresencas}>Atualizar</button></div>
      <AttendanceList items={items} />
    </Card>
  </div>;
}

// Área do aluno com subabas: explorar viagens (ingressar) e minhas viagens
// (confirmar presença depois de ser alocado a uma rota).
function StudentArea({ token, claims, notify }) {
  const [tab, setTab] = useState("explorar");
  return <div className="form-grid">
    <div className="tabs">
      <button className={tab === "explorar" ? "active" : ""} onClick={() => setTab("explorar")}>Explorar viagens</button>
      <button className={tab === "minhas" ? "active" : ""} onClick={() => setTab("minhas")}>Minhas viagens</button>
    </div>
    {tab === "explorar"
      ? <StudentAttendance token={token} claims={claims} notify={notify} />
      : <StudentTrips token={token} claims={claims} notify={notify} />}
  </div>;
}

function StudentTrips({ token, claims, notify }) {
  const profileId = claims.profileId;
  const [viagens, setViagens] = useState([]);
  const [loading, setLoading] = useState(true);
  const limite7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  async function load() {
    setLoading(true);
    try {
      const todas = await api("/api/v1/viagens", { token }).catch(() => []);
      const fim = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
      const presencas = await api(`/api/v1/presencas/aluno/${profileId}/periodo?dataInicio=${today}&dataFim=${fim}`, { token }).catch(() => []);
      const joined = new Set((Array.isArray(presencas) ? presencas : []).map((p) => p.cursoId));
      const minhas = (Array.isArray(todas) ? todas : []).filter((c) => joined.has(c.id));
      const enriched = await Promise.all(minhas.map(async (c) => {
        const diaRef = c.dataInicio || today;
        let rota = null;
        try { rota = await api(`/api/rotas/viagem/${c.id}/minha?data=${diaRef}`, { token }); } catch {}
        return { ...c, rota };
      }));
      setViagens(enriched);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  async function confirmarPresenca(viagem, data) {
    try {
      await api(`/api/v1/presencas/aluno/${profileId}/curso/${viagem.id}/confirmar?data=${data}&status=PRESENTE`, { token, method: "POST" });
      notify(`Presença confirmada para ${formatDate(data)}.`);
      load();
    } catch (err) {
      notify(err.message, "error");
    }
  }

  if (loading) return <Card><Empty text="Carregando suas viagens..." /></Card>;
  if (!viagens.length) return <Card><div className="section-heading"><div><p className="eyebrow">Minhas viagens</p><h3>Viagens em que você ingressou</h3></div></div><Empty text="Você ainda não ingressou em nenhuma viagem. Use a aba Explorar viagens para ingressar." /></Card>;

  return <div className="form-grid">
    {viagens.map((v) => {
      const minhaParada = v.rota?.paradas?.[0];
      const diasConfirmaveis = (v.dias || []).filter((d) => d >= today && d <= limite7);
      return <Card key={v.id}>
        <div className="section-heading"><div><p className="eyebrow">Minha viagem</p><h3>{v.nome}</h3></div>{v.rota ? <span className="status-pill"><span /> Alocado em rota</span> : <Badge tone="amber">Aguardando geração de rota</Badge>}</div>
        <div className="detail-grid">
          <Detail label="Código" value={v.codigo} />
          <Detail label="Destino" value={v.enderecoDestino || "—"} />
          <Detail label="Cidade" value={v.cidade || "—"} />
          <Detail label="Execução" value={v.dataInicio ? `${formatDate(v.dataInicio)} a ${formatDate(v.dataFim)}` : "—"} />
        </div>
        {minhaParada && <p className="muted small-text">Você é a parada {(minhaParada.ordem ?? 0) + 1} da sua rota.</p>}
        <div className="section-heading" style={{ marginTop: 14 }}><div><p className="eyebrow">Confirmar presença</p><h4>Próximos dias (até 7 dias)</h4></div></div>
        <p className="muted small-text">Confirme sua presença para que a equipe gere a rota com os alunos do dia.</p>
        {diasConfirmaveis.length
          ? <div className="chips">{diasConfirmaveis.map((d) => <button key={d} type="button" className="button ghost small" onClick={() => confirmarPresenca(v, d)}>Confirmar {formatDate(d)}</button>)}</div>
          : <Empty text="Nenhum dia para confirmar nos próximos 7 dias." />}
      </Card>;
    })}
  </div>;
}

function AdminAttendance({ token, notify, setPage }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(null);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [items, setItems] = useState([]);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (selected || query.trim().length < 2) { setResults([]); setSearched(false); return; }
    const handle = setTimeout(() => {
      api(`/api/v1/alunos/buscar?q=${encodeURIComponent(query.trim())}`, { token })
        .then((d) => { setResults(Array.isArray(d) ? d : []); setSearched(true); })
        .catch(() => { setResults([]); setSearched(true); });
    }, 300);
    return () => clearTimeout(handle);
  }, [query, selected]);

  function pick(aluno) {
    setSelected(aluno);
    setQuery(`${aluno.nome}${aluno.cpf ? " · " + formatCpf(aluno.cpf) : ""}`);
    setResults([]);
  }
  function clearSelection() { setSelected(null); setQuery(""); setItems([]); }
  async function load(e) {
    e?.preventDefault();
    if (!selected) { notify("Selecione um aluno pela busca.", "error"); return; }
    try { setItems(await api(`/api/v1/presencas/aluno/${selected.id}/periodo?dataInicio=${start}&dataFim=${end}`, { token })); }
    catch (err) { notify(err.message, "error"); }
  }
  return <Card>
    <div className="section-heading">
      <div><p className="eyebrow">Auditoria</p><h3>Consultar presenças</h3></div>
      <button type="button" className="button ghost" onClick={() => setPage && setPage("reports")}>Abrir relatórios →</button>
    </div>
    <form className="inline-form" onSubmit={load}>
      <div className="typeahead">
        <Input label="Aluno (nome, CPF ou matrícula)" value={query} placeholder="Digite o nome, CPF ou matrícula" onChange={(v) => { setQuery(v); if (selected) setSelected(null); }} required />
        {results.length > 0 && <ul className="typeahead-list">
          {results.map((a) => <li key={a.id}><button type="button" onClick={() => pick(a)}><strong>{a.nome}</strong><span>{[a.cpf && formatCpf(a.cpf), a.matricula].filter(Boolean).join(" · ")}</span></button></li>)}
        </ul>}
        {!selected && searched && results.length === 0 && query.trim().length >= 2 && <ul className="typeahead-list"><li><span className="typeahead-empty">Nenhum aluno encontrado. O aluno precisa estar cadastrado (com matrícula) para aparecer aqui.</span></li></ul>}
      </div>
      <Input label="Início" type="date" value={start} onChange={setStart} />
      <Input label="Fim" type="date" value={end} onChange={setEnd} />
      <button className="button primary">Consultar</button>
      {selected && <button type="button" className="button ghost" onClick={clearSelection}>Limpar</button>}
    </form>
    <AttendanceList items={items} />
  </Card>;
}

function RouteMonitor({ token, claims, notify }) {
  const role = claims.role;
  const isMotorista = role === "ROLE_MOTORISTA";
  const [courses, setCourses] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [form, setForm] = useState({
    cursoId: "",
    placa: "",
    origemLatitude: String(FURB.lat),
    origemLongitude: String(FURB.lng),
    destinoLatitude: String(FURB.lat),
    destinoLongitude: String(FURB.lng),
    destinoNome: FURB.nome
  });
  const [rota, setRota] = useState(null);
  const [van, setVan] = useState(null);
  const [conn, setConn] = useState("desconectado");
  const [loading, setLoading] = useState(false);
  const [vehiclesError, setVehiclesError] = useState(false);
  const connRef = useRef(null);

  useEffect(() => {
    api("/api/v1/viagens", { token }).then((d) => setCourses(Array.isArray(d) ? d : [])).catch(() => {});
    api("/veiculos", { token })
      .then((d) => { setVehicles(Array.isArray(d) ? d : []); setVehiclesError(false); })
      .catch((err) => { setVehicles([]); setVehiclesError(true); notify(`Não foi possível carregar os veículos cadastrados: ${err.message}`, "error"); });
  }, []);

  // Localiza o veículo pela placa, diferenciando "lista vazia/falhou" de "placa não cadastrada".
  function localizarVeiculo() {
    const veiculo = vehicles.find((v) => v.placa === normalizePlaca(form.placa));
    if (veiculo) return veiculo;
    if (vehiclesError || vehicles.length === 0)
      notify("Não há veículos carregados. Verifique se o serviço de cadastro está disponível e se há veículos cadastrados.", "error");
    else
      notify("Placa não encontrada entre os veículos cadastrados.", "error");
    return null;
  }

  const rotaId = rota?.id ?? null;

  useEffect(() => {
    if (!rotaId) return;
    let cancelled = false;
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(apiUrl("/api/rotas/hub"), { accessTokenFactory: () => token })
      .withAutomaticReconnect()
      .build();
    connRef.current = connection;

    connection.on("RotaAtualizada", (payload) => {
      if (payload?.id === rotaId) setRota(payload);
    });
    connection.on("PosicaoVan", (p) => {
      if (p?.rotaId === rotaId) setVan({ lat: p.latitude, lng: p.longitude });
    });
    connection.on("EmbarqueConfirmado", (parada) => {
      setRota((r) => (r ? { ...r, paradas: r.paradas.map((x) => (x.alunoId === parada.alunoId ? { ...x, confirmada: true, confirmadaEm: parada.confirmadaEm } : x)) } : r));
    });
    connection.onreconnecting(() => setConn("reconectando"));
    connection.onreconnected(() => { setConn("conectado"); connection.invoke("SubscreverRota", rotaId).catch(() => {}); });
    connection.onclose(() => { if (!cancelled) setConn("desconectado"); });

    setConn("conectando");
    connection.start()
      .then(() => { if (cancelled) return; setConn("conectado"); return connection.invoke("SubscreverRota", rotaId); })
      .catch(() => { if (!cancelled) setConn("erro"); });

    return () => { cancelled = true; connection.stop().catch(() => {}); connRef.current = null; };
  }, [rotaId]);

  async function gerar(event) {
    event.preventDefault();
    const veiculo = localizarVeiculo();
    if (!veiculo) return;
    setLoading(true);
    try {
      let destinoLatitude = Number(form.destinoLatitude);
      let destinoLongitude = Number(form.destinoLongitude);
      let destinoNome = form.destinoNome;
      const curso = courses.find((c) => c.id === form.cursoId);
      if (curso?.enderecoDestino) {
        const consulta = [curso.enderecoDestino, curso.cidade].filter(Boolean).join(", ");
        try {
          const geo = await geocodeAddress(consulta);
          destinoLatitude = geo.lat;
          destinoLongitude = geo.lng;
          destinoNome = curso.enderecoDestino;
        } catch {
          notify("Não foi possível localizar o endereço de destino da viagem; usando destino padrão.", "error");
        }
      }
      const result = await api("/api/rotas/gerar", {
        token,
        method: "POST",
        body: {
          veiculoId: veiculo.id,
          rotaTransporte: null,
          cursoId: form.cursoId || null,
          origemLatitude: Number(form.origemLatitude),
          origemLongitude: Number(form.origemLongitude),
          destinoLatitude,
          destinoLongitude,
          destinoNome
        }
      });
      setVan(null);
      setRota(result);
      notify(`Rota gerada com ${result.paradas.length} parada(s).`);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function carregarAtual() {
    const veiculo = localizarVeiculo();
    if (!veiculo) return;
    try {
      const result = await api(`/api/rotas/motorista/atual?veiculoId=${veiculo.id}`, { token });
      setVan(null);
      setRota(result);
      notify("Rota atual carregada.");
    } catch (err) {
      notify(err.status === 404 ? "Nenhuma rota gerada hoje para este veículo." : err.message, "error");
    }
  }

  function publicarPosicao() {
    if (!rotaId) return;
    if (!navigator.geolocation) { notify("Sem geolocalização disponível.", "error"); return; }
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          await api(`/api/rotas/${rotaId}/posicao`, { token, method: "POST", body: { latitude: coords.latitude, longitude: coords.longitude } });
          setVan({ lat: coords.latitude, lng: coords.longitude });
        } catch (err) { notify(err.message, "error"); }
      },
      () => notify("Não foi possível obter a localização da van.", "error"),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  const stops = (rota?.paradas || []).map((p) => ({ lat: p.latitude, lng: p.longitude, ordem: p.ordem, nome: p.nome, confirmada: p.confirmada }));
  const destino = rota ? { lat: rota.destinoLatitude, lng: rota.destinoLongitude, nome: rota.destinoNome } : { lat: Number(form.destinoLatitude), lng: Number(form.destinoLongitude), nome: form.destinoNome };
  const origem = { lat: Number(form.origemLatitude), lng: Number(form.origemLongitude) };
  const confirmadas = stops.filter((s) => s.confirmada).length;
  const connTone = conn === "conectado" ? "green" : conn === "erro" ? "red" : "amber";

  return <div className="monitor-page">
    <Card>
      <div className="monitor-header">
        <div><p className="eyebrow">Tempo real</p><h3>Minha rota</h3><p className="muted">Informe a placa do seu veículo e carregue a rota gerada para hoje. Acompanhe as paradas e publique sua posição ao vivo.</p></div>
        <form className="monitor-actions" onSubmit={(e) => { e.preventDefault(); carregarAtual(); }}>
          <Field label="Placa do veículo"><input value={form.placa} onChange={(e) => setForm({ ...form, placa: normalizePlaca(e.target.value) })} list="placas-veiculos" placeholder="ABC1D23" required /><datalist id="placas-veiculos">{vehicles.map((v) => <option key={v.id} value={v.placa}>{[v.marca, v.modelo].filter(Boolean).join(" ")}</option>)}</datalist></Field>
          <button className="button primary">Carregar rota atual</button>
        </form>
      </div>
    </Card>
    <div className="monitor-stats">
      <InfoCard kicker="Paradas" value={stops.length} label="alunos na rota" />
      <InfoCard kicker="Embarcados" value={confirmadas} label="confirmaram a bordo" />
      <InfoCard kicker="Distância" value={rota ? `${(rota.distanciaTotalMetros / 1000).toFixed(1)} km` : "—"} label="percurso total" />
      <InfoCard kicker="Conexão" value={<Badge tone={connTone}>{conn}</Badge>} label="canal em tempo real" />
    </div>
    <div className="monitor-layout">
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Mapa</p><h3>{rota ? `Rota ativa · veículo ${vehicles.find((v) => v.id === rota.veiculoId)?.placa || "—"}` : "Acompanhamento ao vivo"}</h3></div>{isMotorista && rota && <button className="button ghost" type="button" onClick={publicarPosicao}>Publicar posição (GPS)</button>}</div>
        {rota
          ? <MapView center={origem} stops={stops} van={van} destino={destino} origem={origem} height={460} />
          : <div className="tracking-placeholder"><div className="map-pin">⌖</div><p>Gere uma rota ou carregue a rota atual do veículo para visualizar o trajeto e a posição da van em tempo real.</p></div>}
      </Card>
      <Card>
        <div className="section-heading"><div><p className="eyebrow">Paradas</p><h3>Ordem de embarque</h3></div></div>
        <div className="student-list">
          {stops.length
            ? stops.map((s, i) => <div className={`student-item ${s.confirmada ? "selected" : ""}`} key={`${s.ordem}-${i}`}><strong>{(s.ordem ?? i) + 1}. {s.nome || "Parada"}</strong><span>{s.lat.toFixed(5)}, {s.lng.toFixed(5)}</span><Badge tone={s.confirmada ? "green" : "amber"}>{s.confirmada ? "A bordo" : "Aguardando"}</Badge></div>)
            : <Empty text="Nenhuma parada na rota ainda." />}
        </div>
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
    <Sync token={token} notify={notify} />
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
