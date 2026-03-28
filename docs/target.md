# Mental Model & Objectives: Job Hunter AI

## 🎯 Objetivos (Objectives)
O objetivo principal deste projeto é atuar como um **Agente Autônomo Recrutador** (AI Job Hunter).
- **Automação de Busca**: Eliminar o processo manual e repetitivo de pesquisar abas e plataformas uma a uma (LinkedIn, Glassdoor, Indeed, GitHub).
- **Match de Perfil**: Analisar automaticamente dezenas de vagas abertas pela web e validá-las contra as restrições e qualificações exatas do currículo do usuário (`user-prompt.md`).
- **Extração de Dados Estruturados**: Interpretar páginas desorganizadas e consolidar essas informações em matrizes facilmente legíveis (arquivos `.csv` exportados na pasta `exports/hunts`).

## 🧠 Modelo Mental da Implementação (Mental Model)
A implementação agora segue a arquitetura **ReAct (Reasoning and Acting)** via Tool Calling (Chamada de Ferramentas), gerenciada nativamente pelo Google Gemini num modelo monolítico construído em cima do **Bun** (`index.js`).

### 1. O Cérebro (Google GenAI)
O cerne do projeto não está em regras rígidas ou dezenas de `if/elses` de raspagem *Hard-coded*. A inteligência de decisão sobre o que pesquisar, onde pesquisar, de que forma filtrar os textos e qual nota dar a vaga são **totalmente delegadas ao LLM (Gemini 2.5 Flash)**. O nosso script atua apenas como um "corpo" com mãos automatizadas entregando o que o "cérebro" solicita.

### 2. Os Membros / Ferramentas (Tool Calling)
O agente possui ferramentas de hardware que o conectam ao mundo externo:
- **`scrape_job_platform` (Visão Avançada)**: Uma ponte em **Playwright**. Ao tentar automatizar o LinkedIn, Glassdoor e Indeed, o projeto enfrentava enormes barreiras corporativas (APIs MCP trancadas via Cloud e proteções Anti-Bot). Esta ferramenta abre um navegador invisível real (Chromium), acessa o portal desejado via web, desce a página para forçar o carregamento oculto de vagas e devolve o texto denso da tela de volta à IA.
- **`fetch_url` (Visão Simples)**: Leitura rápida e barata usando os protocolos nativos de requisição, muito útil para ler as *Issues* do GitHub, dado que a plataforma é amigável.
- **`write_csv_file` (Mão de Escrita)**: Habilidade tátil do agente que dá permissão explícita à IA para mexer no sistema de pastas locais instanciando as respostas processadas em CSV.

### 3. O Loop de Execução Contínuo
O script opera um ciclo de feedback:
1. **Ignição**: Lê o `user-prompt.md` e entrega ao LLM a missão global.
2. **Avaliação**: O Gemini entende o desafio, decide interagir com as plataformas de vaga e paralisa sua linha de raciocínio, retornando um Pedido de Execução de Ferramenta.
3. **Mecânica (Node/Bun)**: O script capta esse pedido, abre os navegadores no fundo, executa as pesquisas indicadas pelo LLM e joga a massa de páginas HTML/Texto de volta na "conversa".
4. **Resolução**: Ao estar satisfeito com o número de vagas capturadas, ele processa todo o texto retornado num instante, define notas de combinação, cria a planilha exportando os resultados usando a `write_csv_file` e dá o diálogo como finalizado.

### Resumo Arquitetural
`[ Mission Prompt ] -> [ Gemini API (Controlador) ] <-> [ Playwright Headless ] => [ .CSV Output ]`
Este modelo separa de forma extremamente inteligente a responsabilidade de *obtenção de dados rudimentares* (Scraper Node) e o peso da complexidade de *análise e refino* (LLM GenAI).
