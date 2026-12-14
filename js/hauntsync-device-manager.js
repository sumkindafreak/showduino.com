/* Account inventory preview. No device authentication or command transport. */
(function () {
  'use strict';
  const status = document.getElementById('device-status');
  const list = document.getElementById('account-devices');
  const refresh = document.getElementById('refresh-devices');
  function add(parent, tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.append(node);
    return node;
  }
  async function load() {
    refresh.disabled = true;
    list.replaceChildren();
    status.textContent = 'Checking account…';
    try {
      const service = window.ShowduinoSupabase;
      if (!service) throw new Error('Account service unavailable');
      const user = await service.getCurrentUser();
      if (!user) { status.textContent = 'Sign in to view account inventory.'; return; }
      const {data, error} = await service.client().from('devices')
        .select('id,name,device_type').eq('user_id', user.id)
        .order('created_at', {ascending: false});
      if (error) throw error;
      for (const device of data || []) {
        const card = document.createElement('article');
        card.className = 'card';
        add(card, 'h3', device.name);
        add(card, 'p', device.device_type);
        add(card, 'p', 'Physical pairing: not verified');
        add(card, 'p', 'Online and emergency status: unknown');
        list.append(card);
      }
      status.textContent = data?.length ? data.length + ' account inventory entries. Live connectivity unavailable.' : 'No account inventory entries. Browser-local hardware records are separate.';
    } catch (error) {
      list.replaceChildren();
      status.textContent = 'Account inventory unavailable. No device status can be confirmed.';
      console.warn('[HauntSync devices] Inventory request failed', error?.code || 'unavailable');
    } finally { refresh.disabled = false; }
  }
  refresh.addEventListener('click', load);
  load();
})();
