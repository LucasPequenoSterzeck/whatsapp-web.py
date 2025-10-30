// inject_send.js
(function () {
  if (window.WA_sendMessage) return; // já injetado

  function waitForStore(retries = 0) {
    return new Promise((resolve, reject) => {
      if (window.Store && window.Store.Msg) return resolve(window.Store);
      if (retries > 50) return reject(new Error('Store não encontrada'));
      setTimeout(() => {
        resolve(waitForStore(retries + 1));
      }, 200);
    });
  }

  async function sendViaStore(jid, text) {
    // jid ex: 5511999999999@c.us ou grupo g.us
    const Store = await waitForStore();
    return new Promise((resolve, reject) => {
      try {
        // criar chat se necessário
        let chat = Store.Chat.get(jid);
        if (!chat) {
          // tenta criar chat
          Store.Chat.create({id: jid}).then(c => chat = c).catch(()=>{});
        }

        // cria mensagem
        const msg = new Store.Msg({
          ack: 0,
          id: Store.Msg.newId(),
          from: Store.Conn.wid, // remetente
          to: jid,
          local: true,
          self: 'out',
          t: parseInt((Date.now() / 1000).toFixed(0)),
          body: text,
          isNewMsg: true
        });

        // adiciona e envia
        chat.sendMessage(msg).then((result) => {
          resolve(result);
        }).catch(err => {
          // em algumas versões chat.sendMessage não retorna promise — fallback:
          try {
            Store.sendMessage(jid, text);
            resolve({status: 'sent-fallback'});
          } catch (e) {
            reject(e);
          }
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  // fallback para WAPI se existir (compatibilidade)
  async function sendViaWapi(jid, text) {
    if (window.WAPI && typeof window.WAPI.sendMessage === 'function') {
      return window.WAPI.sendMessage(jid, text);
    }
    throw new Error('WAPI não disponível');
  }

  window.WA_sendMessage = async function (jid, text) {
    if (!jid || !text) throw new Error('jid ou text inválido');
    // preferir Store, senão WAPI
    try {
      return await sendViaStore(jid, text);
    } catch (e) {
      try {
        return await sendViaWapi(jid, text);
      } catch (err) {
        throw err;
      }
    }
  };

  // sinaliza sucesso
  return true;
})();
