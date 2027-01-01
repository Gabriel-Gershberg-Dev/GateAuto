import { reload, sendEmailVerification } from 'firebase/auth';
import { useTranslation } from 'react-i18next';
import { call } from '../api';
import { go } from '../router';
import { gateName, useSession } from '../session';
import { useDialogs } from '../ui';

/** Guests can't share. Says so, offers the upgrade, and returns true. */
export function useNeedAccount() {
  const { t } = useTranslation();
  const { me } = useSession();
  const { ask } = useDialogs();
  return () => {
    if (!me.guest) return false;
    void ask({ title: t('gates.shareNeedsAccount'), body: t('gates.shareNeedsAccountMsg'), ok: t('common.upgrade'), cancel: t('common.notNow') })
      .then((yes) => yes !== null && go('/settings'));
    return true;
  };
}

/** Sends the link, or picks up that they already opened it. */
export function useVerifyEmail() {
  const { t } = useTranslation();
  const { me, setVault } = useSession();
  const { attempt, toast } = useDialogs();
  return async () => {
    const sent = await attempt(async () => {
      // They may have opened the link already, in another tab or on the phone.
      await reload(me.user);
      if (me.user.emailVerified) {
        await me.user.getIdToken(true);
        // Loaded with the new token, so invites to this address show up.
        setVault(await call('vault', {}));
        return false;
      }
      await sendEmailVerification(me.user);
      return true;
    });
    if (sent !== undefined) toast(t(sent ? 'web.verifySent' : 'web.verified'));
  };
}

/** Asks for a code when there is none, shows what is in the invite, then adds it. */
export function useAcceptInvite() {
  const { t } = useTranslation();
  const { vault, setVault } = useSession();
  const { ask, attempt, toast } = useDialogs();
  return async (known?: string) => {
    const code = known ?? (await ask({
      title: t('systems.codeTitle'), body: t('systems.codeMsg'), ok: t('common.ok'), cancel: t('common.cancel'),
      input: { label: t('common.code'), placeholder: t('systems.codePlaceholder'), maxLength: 20 },
    }));
    if (!code) return;
    const found = await attempt(() => call('invitePreview', { code }));
    if (!found) return;
    const { invite } = found;
    const from = invite.fromName || t('systems.someone');
    // The phone app and the server both call a gate the same one by its device.
    const have = new Map(vault.gates.map((g) => [g.deviceId, gateName(g)]));
    const fresh = invite.gates.filter((g) => !have.has(g.deviceId));
    const body = fresh.length === 0
      ? t('systems.allOwnedMsg')
      : invite.gates.length === 1
        ? t('systems.acceptOne', { gate: invite.gates[0].name, name: from })
        : `${t('systems.acceptMany', { count: invite.gates.length, name: from })}\n\n${invite.gates
            .map((g) => `${g.name} · ${t(have.has(g.deviceId) ? 'systems.alreadyHave' : 'systems.toAdd')}`)
            .join('\n')}`;
    const yes = await ask({
      title: t(fresh.length === 0 ? 'systems.allOwnedTitle' : 'systems.acceptTitle'), body,
      ok: t('common.accept'), cancel: t(known ? 'common.decline' : 'common.notNow'),
    });
    if (yes === null) {
      if (!known) return;
      // Closing the popup is not a no, so ask before turning the invite down.
      const sure = await ask({ title: `${t('common.decline')}?`, body: invite.gates.map((g) => g.name).join(', '), ok: t('common.decline'), cancel: t('common.notNow'), danger: true });
      if (sure === null) return;
      const v = await attempt(() => call('inviteDecline', { code }));
      if (v) setVault(v);
      return;
    }
    toast(t('systems.copying'));
    const v = await attempt(() => call('inviteAccept', { code }));
    if (v) { setVault(v); toast(t('common.done')); go('/'); }
  };
}
