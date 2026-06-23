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

## Conectar ao Gateway implantado

As chamadas usam a variável de build `VITE_API_BASE_URL`. Para executar o Vite
contra o Azure:

```bash
VITE_API_BASE_URL=https://api-gateway.gentlemushroom-414bf899.brazilsouth.azurecontainerapps.io \
  npm run dev
```

Para gerar a versão estática:

```bash
VITE_API_BASE_URL=https://api-gateway.gentlemushroom-414bf899.brazilsouth.azurecontainerapps.io \
  npm run build
```

A imagem Docker usa esse Gateway como padrão. Outro ambiente pode ser informado
no build:

```bash
docker build \
  --build-arg VITE_API_BASE_URL=https://outro-gateway.exemplo.com \
  -t transporte-frontend .
```

O `docker-compose.local.yml` fornece a variável vazia. Dessa forma, o frontend
local preserva URLs relativas e usa o proxy Nginx para `api-gateway:8080`.
