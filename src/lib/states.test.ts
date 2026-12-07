import { expect } from 'chai';
import { ACCOUNT_STATE_DEFS, DEVICE_STATE_DEFS } from './states';

const LANGS = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

describe('state definitions', () => {
    const all = [...DEVICE_STATE_DEFS, ...ACCOUNT_STATE_DEFS];

    it('have names in all 11 languages', () => {
        for (const def of all) {
            const name = def.common.name as Record<string, string>;
            for (const l of LANGS) {
                expect(name[l], `${def.id} ${l}`).to.be.a('string').and.not.empty;
            }
        }
    });

    it('use every detailed role only once per channel', () => {
        const seen = new Map<string, string>();
        for (const def of all) {
            const role = def.common.role;
            if (def.type !== 'state' || !role?.includes('.')) {
                continue;
            }
            const key = `${def.id.split('.')[0]}|${role}`;
            expect(seen.has(key), `${def.id} and ${seen.get(key)} both use ${role}`).to.equal(false);
            seen.set(key, def.id);
        }
    });
});
