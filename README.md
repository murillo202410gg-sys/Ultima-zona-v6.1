# Última Zona — servidor online (até 4 jogadores)

Arquivos (todos na raiz do repositório): `server.js`, `package.json`, `render.yaml`, `index.html`.

## Hospedar grátis no Render
1. Extraia o ZIP. No github.com crie um repositório e use **Add file → Upload files** para enviar os arquivos.
2. No render.com entre com o GitHub → **New → Web Service** → escolha o repositório.
3. Build Command: `npm install` | Start Command: `npm start` | Instance Type: **Free**.
4. Abra o endereço gerado (`https://SEU-NOME.onrender.com`).

## Jogar
1. Todos abrem esse endereço no Chrome e criam conta.
2. Um toca em **JOGAR ONLINE → CRIAR SALA** e envia o código.
3. Os outros digitam o código e tocam em **ENTRAR**. O dono toca em **INICIAR PARTIDA**.

## Mapas e modos
- **Battle Royale:** mapa grande (centro, Vila Nova, Favela do Morro, base militar, fazendas, floresta e serra).
- **1v1 e 2v2:** arena pequena e simétrica. No modo offline, o 2v2 vem com um bot aliado.
- **Online:** o dono da sala escolhe o modo no lobby. 1v1 exige 2 jogadores e 2v2 exige 4 (Time A: vagas 1 e 3; Time B: vagas 2 e 4).
- Toque no minimapa (ou tecle M) para ver o mapa inteiro.

## Novidades da versão 6
- **Lobby 3D:** personagem animado (arraste para girar), modos, JOGAR (contra bots), PARTIDA RÁPIDA, SALA COM AMIGOS, Inventário, Loja, Perfil e Ajustes.
- **Partida rápida:** o servidor junta quem escolheu o mesmo modo e começa sozinho após 10 s com jogadores suficientes (25 s depois de uma partida).
- **Arsenal:** skins com raridade e acessórios por arma (mira, cano, carregador, empunhadura, chaveiro), com inspeção 3D. Fica salvo na conta e aparece para os outros jogadores.
- **Espectador:** depois de eliminado, ◀ ▶ (ou setas / Q e E) trocam o alvo; arraste para girar a câmera. Em 1v1/2v2 só é possível assistir o aliado.
- **Replay:** até 11 s antes da eliminação (menos se a partida acabou de começar), gravado pelo servidor no online. Pausar, repetir, câmera lenta, trocar câmera e pular. Tecle Espaço para pausar e Esc para pular.

## O que é validado pelo servidor
- Vida, dano, eliminações, zona, cadência e alcance dos tiros e o conteúdo do replay.
- As posições vêm dos aparelhos (com bloqueio de teleporte) e o servidor não verifica paredes no tiro.
- Moedas e itens comprados ficam salvos no aparelho; o servidor não confere se o jogador é dono da skin ou do acessório.

## Limites do plano gratuito
- O servidor dorme após 15 minutos sem tráfego; o primeiro acesso depois leva cerca de 1 minuto.
- Se o servidor reiniciar, as salas abertas são perdidas (ficam na memória).
- Há limite mensal de horas e de tráfego.

## Testar no PC
`npm install && npm start`, depois abra `http://localhost:3000`.

## Quando atualizar o jogo
Envie o novo `index.html` e `server.js` juntos.
