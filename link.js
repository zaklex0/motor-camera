// One local WebSocket carries connection setup and camera controls.
class CameraLink {
  constructor(role, token, handler, onState) {
    this.role = role;
    this.token = token;
    this.handler = handler;
    this.onState = onState;
    this.closed = false;
    this.connect();
  }
  connect() {
    this.socket = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/signal?role=${this.role}&token=${encodeURIComponent(this.token)}`);
    let queue = Promise.resolve();
    this.socket.onmessage = event => {
      queue = queue.then(() => this.handler(JSON.parse(event.data))).catch(error => this.onState(error.message));
    };
    this.socket.onopen = () => this.onState("Сервер подключён");
    this.socket.onclose = event => {
      this.onState("Соединение с сервером закрыто");
      if (!this.closed && event.code !== 4001) this.retry = setTimeout(() => this.connect(), 1500);
    };
    this.socket.onerror = () => this.onState("Ошибка соединения с ПК");
  }
  send(message) {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}

function makePeer(link, onTrack, onState) {
  const pc = new RTCPeerConnection({ iceServers: [] });
  pc.onicecandidate = event => {
    if (event.candidate) link.send({ type: "candidate", candidate: event.candidate.toJSON() });
  };
  pc.ontrack = onTrack;
  pc.onconnectionstatechange = () => onState(pc.connectionState);
  return pc;
}
