# Frontend — Transporte Escolar

Interface React para os serviços do projeto, com telas específicas para:

- administrador: contas, cursos, veículos, presenças, relatórios e sync;
- motorista: relatórios, indicadores e área reservada para rotas;
- aluno: confirmação/consulta de presença e frequência própria.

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
