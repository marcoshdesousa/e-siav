# Prova online NR-22 · Marcação Topográfica e Cristas (SENAI × Vale)

Site provisório, separado do resto do App do DBV, no mesmo servidor:

- Aluno: `https://appdodbv.onrender.com/nr22`
- Painel: `https://appdodbv.onrender.com/nr22/admin`

No lugar do Supabase e do GitHub Pages, a prova usa o servidor e o banco do próprio app. As regras são as mesmas: correção no servidor, gabarito nunca enviado durante a prova, anti-cola, tokens por tentativa e painel com senha em bcrypt.

## Antes de usar

1. **Gabarito (obrigatório):** no Render, em *Environment*, crie a variável `NR22_GABARITO` com as letras corretas das 7 questões, em ordem (sem espaços). O gabarito fica fora do código porque o repositório é público. Sem essa variável, as questões entram sem resposta, o site mostra "O sistema ainda não foi configurado" e o painel pede para completar o gabarito na aba Perguntas (também dá para fazer por lá).
2. **Senha do painel:** usuário `051531` e senha inicial `051531`. Entre em `/nr22/admin` e troque a senha na aba **Conta** logo no primeiro acesso. Para começar com outra senha, crie antes do primeiro deploy a variável `NR22_ADMIN_PASSWORD`.
3. **Logos:** coloque os arquivos oficiais em `server/nr22/public/logos/vale.png` e `server/nr22/public/logos/senai.png` (PNG com fundo transparente). Sem eles, o selo mostra "VALE" e "SENAI" em texto.

## Arquivos

- `server/nr22/index.js`: banco (tabelas `nr22_*`), funções `quiz_*` e `admin_*` (`POST /api/nr22/rpc/<função>`) e varredura a cada 15 s.
- `server/nr22/public/index.html`, `assets/quiz.js`: prova do aluno e anti-cola.
- `server/nr22/public/admin/index.html`, `assets/admin.js`: painel, PDF e CSV.
- `server/nr22/public/assets/vendor/`: jsPDF 2.5.1 e jsPDF-AutoTable 3.8.2 (licença MIT em `LICENSES.txt`).
- `test/nr22.test.js`: critérios de aceite do servidor.

## Observações

- iPhone não permite tela cheia em sites: lá a prova segue sem tela cheia, mas os outros eventos continuam anulando.
- **Reiniciar avaliação** (painel) apaga todas as tentativas, respostas e eventos de cola; as perguntas continuam.
