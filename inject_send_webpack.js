// inject_send_webpack.js
(function () {
  if (window.WA_sendMessage) return true;

  function tryExposeStore() {
    // 1) se já existe
    if (window.Store && window.Store.Chat) return window.Store;

    // 2) tentar encontrar em webpackChunk (nova forma)
    try {
      if (window.webpackChunkwhatsapp_web_client) {
        // percorre chunks tentando achar o cache de módulos
        for (const chunk of window.webpackChunkwhatsapp_web_client) {
          try {
            const modules = chunk[1];
            for (const m in modules) {
              try {
                const mod = modules[m];
                if (typeof mod !== 'function') continue;
                // tenta executar para obter export (não executar módulos perigosos)
                // buscamos referências a Chat/Msg/Contact
                const src = mod.toString();
                if (src.includes('Chat') && src.includes('Msg') && src.includes('sendMessage')) {
                  // tentaremos requerer pelo id — mas sem acesso ao require local, pulamos
                }
              } catch (e) {}
            }
          } catch (e) {}
        }
      }
    } catch (e) {}

    // 3) tentar webpackJsonp (antiga)
    try {
      if (window.webpackJsonp) {
        let found = null;
        window.webpackJsonp.push([
          ['__extra_id__'],
          {},
          function (r) {
            for (let m in r.c) {
              try {
                const module = r.c[m].exports;
                if (!module) continue;
                // heurística: procurar por objetos com Chat/Msg/Contact
                if (module.Chat || module.Msg || (module.default && (module.default.Chat || module.default.Msg))) {
                  found = module.default || module;
                  break;
                }
                if (typeof module === 'object') {
                  for (const k in module) {
                    if (module[k] && (module[k].prototype && module[k].prototype.sendMessage)) {
                      found = module;
                      break;
                    }
                  }
                }
              } catch (e) {}
            }
          }
        ]);
        if (found) return found;
      }
    } catch (e) {}

    // 4) tentar procurar por window.Store em todos os objetos globais (cauteloso)
    try {
      const keys = Object.keys(window);
      for (const k of keys) {
        try {
          const val = window[k];
          if (!val || typeof val !== 'object') continue;
          // heurística simples
          if (val.Chat && val.Msg) return val;
        } catch (e) {}
      }
    } catch (e) {}

    return null;
  }

  // tentamos expor Store por várias estratégias e construímos funções de envio
  try {
    const Store = tryExposeStore();

    // fallback: procurar por estruturas em webpack require cache (v8 trick)
    let candidate = Store;
    if (!candidate) {
      try {
        // função que explora propriedades internas de window (mais custoso)
        Object.keys(window).forEach(k => {
          try {
            const v = window[k];
            if (!candidate && v && v.Chat && v.Msg) candidate = v;
          } catch (e) {}
        });
      } catch (e) {}
    }

    // se ainda não achou, tenta usar uma abordagem que injeta um módulo para capturar require
    if (!candidate) {
      try {
        (function () {
          // procura por webpack require (v2/v3/v4 patterns)
          for (const g in window) {
            try {
              const obj = window[g];
              if (obj && obj.c && typeof obj.c === 'object') {
                for (const id in obj.c) {
                  try {
                    const m = obj.c[id].exports;
                    if (m && (m.Chat || m.Msg || (m.default && (m.default.Chat || m.default.Msg)))) {
                      candidate = m.default || m;
                      break;
                    }
                  } catch (e) {}
                }
              }
            } catch (e) {}
            if (candidate) break;
          }
        })();
      } catch (e) {}
    }

    // se encontramos candidate com métodos de envio, padroniza para window.Store
    if (candidate && (candidate.Chat || candidate.Msg || candidate.sendMessage || candidate.default)) {
      window.Store = candidate.default ? candidate.default : candidate;
    }

    // Se ainda sem Store, nada mal: criamos um WA_sendMessage usando uma técnica visível (abrir chat + uso de input)
    if (!window.Store) {
      // cria um WA_sendMessage que usa a UI (abrir o chat e simular paste+enter) — menos elegante, mas funciona
      window.WA_sendMessage = async function (jid, text) {
        return new Promise((resolve, reject) => {
          try {
            const phone = jid.split('@')[0];
            const url = `https://web.whatsapp.com/send?phone=${phone}&text&app_absent=0`;
            window.location.href = url;
            // aguardar carregamento do campo e inserir
            const start = Date.now();
            (function poll() {
              try {
                // input contenteditable
                const editable = document.querySelector("div[contenteditable='true'][data-tab]");
                if (editable && editable.isContentEditable) {
                  editable.focus();
                  // usar clipboard API se disponível
                  try {
                    navigator.clipboard.writeText(text).then(() => {
                      // colar via execCommand (alguns browsers bloqueiam)
                      document.execCommand('paste');
                      // fallback inserir via insertText
                      document.execCommand('insertText', false, text);
                      // simula Enter
                      const ev = new KeyboardEvent('keydown', {key:'Enter', code:'Enter', bubbles:true});
                      editable.dispatchEvent(ev);
                      resolve({status:'sent-ui-fallback'});
                    }).catch(() => {
                      document.execCommand('insertText', false, text);
                      const ev = new KeyboardEvent('keydown', {key:'Enter', code:'Enter', bubbles:true});
                      editable.dispatchEvent(ev);
                      resolve({status:'sent-ui-fallback'});
                    });
                  } catch (e) {
                    // última tentativa
                    document.execCommand('insertText', false, text);
                    const ev = new KeyboardEvent('keydown', {key:'Enter', code:'Enter', bubbles:true});
                    editable.dispatchEvent(ev);
                    resolve({status:'sent-ui-fallback'});
                  }
                  return;
                }
              } catch (e) {}
              if (Date.now() - start > 20000) return reject(new Error('timeout waiting for UI field'));
              setTimeout(poll, 400);
            })();
          } catch (e) {
            reject(e);
          }
        });
      };
      return true;
    }

    // se chegamos aqui e temos window.Store, construímos WA_sendMessage usando store APIs
    window.WA_sendMessage = async function (jid, text) {
      if (!window.Store) throw new Error('Store não disponível');
      // heurísticas para enviar via Chat/Msg ou métodos helper
      try {
        const Chat = window.Store.Chat;
        const Msg = window.Store.Msg;
        let chat = Chat.get(jid);
        if (!chat) {
          await Chat.openDirectChat ? Chat.openDirectChat(jid) : null;
          chat = Chat.get(jid) || Chat.create && await Chat.create(jid);
        }
        // se Msg constructor disponível
        if (Msg) {
          const msgObj = new Msg({
            ack: 0,
            id: Msg.newId ? Msg.newId() : window.Store.Msg ? window.Store.Msg.newId() : String(Date.now()),
            from: window.Store.Conn ? window.Store.Conn.wid : undefined,
            to: jid,
            local: true,
            self: 'out',
            t: parseInt((Date.now() / 1000).toFixed(0)),
            body: text,
            isNewMsg: true
          });
          if (chat && typeof chat.sendMessage === 'function') {
            return chat.sendMessage(msgObj);
          } else if (window.Store && window.Store.sendMessage) {
            return window.Store.sendMessage(jid, text);
          } else {
            // fallback UI se nada funcionar
            return window.WA_sendMessage(jid, text); // recursion goes to UI fallback created earlier
          }
        } else if (window.Store && window.Store.sendMessage) {
          return window.Store.sendMessage(jid, text);
        } else {
          // fallback UI
          return window.WA_sendMessage(jid, text);
        }
      } catch (e) {
        // se falhar, fallback UI
        try {
          return await (function () {
            const phone = jid.split('@')[0];
            const url = `https://web.whatsapp.com/send?phone=${phone}&text&app_absent=0`;
            window.location.href = url;
            return new Promise((resolve, reject) => {
              const start = Date.now();
              (function poll() {
                try {
                  const editable = document.querySelector("div[contenteditable='true'][data-tab]");
                  if (editable) {
                    editable.focus();
                    document.execCommand('insertText', false, text);
                    const ev = new KeyboardEvent('keydown', {key:'Enter', code:'Enter', bubbles:true});
                    editable.dispatchEvent(ev);
                    resolve({status:'sent-ui-fallback'});
                    return;
                  }
                } catch (e) {}
                if (Date.now() - start > 20000) return reject(new Error('timeout'));
                setTimeout(poll, 400);
              })();
            });
          })();
        } catch (err) {
          throw err;
        }
      }
    };

    return true;
  } catch (e) {
    throw e;
  }
})();
