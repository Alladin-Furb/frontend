# Frontend — Transporte Escolar

Interface React para os serviços do projeto, com telas específicas para:

- administrador: contas, cursos, veículos, monitoramento de presenças,
  calendário, relatórios e sync;
- motorista: calendário, relatórios, indicadores e área reservada para rotas;
- aluno: confirmação/consulta de presença, ponto de embarque, calendário e
  frequência própria.

O frontend incorpora as partes compatíveis da interface original do Attendance:

- confirmação diária;
- endereço e coordenadas do ponto de embarque;
- uso da geolocalização do navegador;
- calendário mensal com dias úteis, finais de semana e feriados;
- exportação do calendário para CSV;
- painel administrativo de monitoramento de presenças.

O ponto de embarque fica salvo no navegador porque o contrato atual do
Attendance ainda não persiste coordenadas. Telemetria da van e calendário vindo
do banco também não são consultados, pois os endpoints legados
`/api/vans/localizacao/tempo-real` e `/api/calendar` não são publicados pelo
Gateway atual.

Na tela de contas, o administrador pode gerar uma senha temporária. Ela é
exibida somente na resposta de redefinição e o Auth continua armazenando apenas
o hash da nova senha.

## Docker

Na raiz do workspace:

```bash
docker compose -f docker-compose.local.yml up -d --build
```

Acesse `http://localhost:3000`.

Credenciais administrativas locais:

```text
admin@local.test
admin123
```

## Desenvolvimento

```bash
npm install
npm run dev
```

O Vite encaminha as chamadas de API para `http://localhost:8080`.

## Deploy na Vercel

O arquivo `vercel.json` encaminha as rotas `/api`, `/admin`, `/alunos`,
`/motoristas` e `/veiculos` para o Gateway Azure:

```text
https://api-gateway.gentlemushroom-414bf899.brazilsouth.azurecontainerapps.io
```

Não configure `VITE_API_BASE_URL` na Vercel. O frontend deve fazer chamadas
relativas, por exemplo `/api/auth/login`, para que o proxy evite bloqueios de
CORS no navegador.

Configuração do projeto na Vercel:

```text
Framework Preset: Vite
Build Command: npm run build
Output Directory: dist
Root Directory: raiz do repositório frontend
```

Após adicionar ou alterar `vercel.json`, é necessário realizar um novo deploy.

## Desenvolvimento e outros ambientes

Para executar o frontend local contra o Gateway Azure sem CORS:

```bash
VITE_PROXY_TARGET=https://api-gateway.gentlemushroom-414bf899.brazilsouth.azurecontainerapps.io \
  npm run dev
```

Abra `http://localhost:3000`. O navegador chama URLs relativas e o Vite
encaminha as requisições para o Azure.

Sem `VITE_PROXY_TARGET`, o proxy usa `http://localhost:8080`.

A variável `VITE_API_BASE_URL` continua disponível para builds onde o Gateway
já permite CORS, mas não é necessária na Vercel nem no desenvolvimento local
com proxy.

O `docker-compose.local.yml` fornece a variável vazia. Dessa forma, o frontend
local preserva URLs relativas e usa o proxy Nginx para `api-gateway:8080`.
