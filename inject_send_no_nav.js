// inject_send_no_nav.js
(function () {
  if (window.WA_sendMessage) return true;

  function tryExposeStore() {
    if (window.Store && window.Store.Chat) return window.Store;
    try {
      if (window.webpackChunkwhatsapp_web_client) {
        for (const chunk of window.webpackChunkwhatsapp_web_client) {
          try {
            const modules = chunk[1];
            for (const m in modules) {
              try {
                const mod = modules[m];
                if (typeof mod !== 'function') continue;
                const src = mod.toString();
                if (src.includes('Chat') && src.includes('Msg') && src.includes('sendMessage')) {
                  // heurística — nada agressivo aqui
                }
              } catch (e) {}
            }
          } catch (e) {}
        }
      }
    } catch (e) {}
    // tentativa cautelosa de buscar por objetos com Chat/Msg
    try {
      for (const k of Object.keys(window)) {
        try {
          const v = window[k];
          if (v && typeof v === 'object' && v.Chat && v.Msg) return v;
        } catch (e) {}
      }
    } catch (e) {}
    return null;
  }

  try {
    const candidate = tryExposeStore();
    if (candidate && (candidate.Chat || candidate.Msg || candidate.sendMessage)) {
      window.Store = candidate.default ? candidate.default : candidate;
      // constrói WA_sendMessage usando Store se possível
      window.WA_sendMessage = async function (jid, text) {
        if (!window.Store) throw new Error('Store indisponível');
        try {
          const Chat = window.Store.Chat;
          const Msg = window.Store.Msg;
          let chat = Chat.get(jid);
          if (!chat) {
            if (Chat.openDirectChat) await Chat.openDirectChat(jid);
            chat = Chat.get(jid) || (Chat.create && await Chat.create(jid));
          }
          if (Msg) {
            const msgObj = new Msg({
              ack: 0,
              id: Msg.newId ? Msg.newId() : String(Date.now()),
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
            }
          }
          throw new Error('Método de envio não encontrado');
        } catch (e) {
          throw e;
        }
      };
      return true;
    } else {
      // NÃO fazer navegação automática — apenas sinalizar que não encontrou Store
      throw new Error('Store não exposto — fallback UI deve ser executado pelo Selenium (sem navegação pelo script).');
    }
  } catch (e) {
    throw e;
  }
})();
