import { expect } from 'chai';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FetchFn } from './auth';
import { McNetworkError } from './auth';
import { RecipeClient } from './recipes';
import { buildRecipePayload, describeSetting, OwnRecipeError, previewRecipe, validateOwnRecipe } from './ownRecipe';

const KIRSCH = JSON.parse(readFileSync(join(__dirname, '../../examples/kirschragout.json'), 'utf8'));

describe('own recipe', () => {
    it('example recipe is valid and becomes the write format of the website', () => {
        const p: any = buildRecipePayload(KIRSCH);
        expect(p).to.include({ status: 'draft', source: 'member', languageLocale: 'de-DE', complexityId: 99 });
        expect(p.deviceTypeIds).to.deep.equal([13]);
        const ss = p.servingSizes[0];
        expect(ss).to.include({ id: null, isDefault: true, amount: 4, unit: 'Portionen', readyInTime: 20 });
        expect(ss.ingredientGroups).to.have.length(1);
        expect(ss.ingredientGroups[0].ingredients[0]).to.include({ amount: '350', unit: 'g', order: 0 });
        expect(p.nutrients).to.deep.equal([
            { name: 'calories', unit: 'kCal', amount: 200 },
            { name: 'protein', unit: 'g', amount: 1 },
            { name: 'carbohydrate', unit: 'g', amount: 46 },
            { name: 'fat', unit: 'g', amount: 0 },
        ]);
        expect(ss.steps).to.have.length(13);
        expect(ss.steps[0]).to.not.have.property('mode');
        expect(ss.steps[1].mode.deviceSettings).to.deep.equal([{ order: 0, weight: 350 }]);
        expect(ss.steps[5].mode).to.deep.equal({
            type: 'customized',
            modeSetting: null,
            deviceSettings: [{ order: 0, temperature: 100, speed: 1, time: 360, clockwise: true }],
        });
        expect(ss.steps[11].mode.deviceSettings[0]).to.include({ clockwise: false, temperature: 90, time: 180 });
    });

    it('scale step and ingredient groups', () => {
        const p: any = buildRecipePayload({
            title: 'Test',
            groups: [
                { name: 'Teig', ingredients: [{ name: 'Mehl', amount: 200, unit: 'g' }] },
                { name: 'Füllung', ingredients: [{ name: 'Äpfel' }] },
            ],
            steps: [{ title: 'Mehl abwiegen', setting: { weight: 200 } }],
        });
        const ss = p.servingSizes[0];
        expect(ss.ingredientGroups.map((g: any) => g.isDefault)).to.deep.equal([true, false]);
        expect(ss.ingredientGroups[1].ingredients[0].amount).to.equal('');
        expect(ss.steps[0].mode).to.deep.equal({
            type: 'scale',
            modeSetting: null,
            deviceSettings: [{ order: 0, weight: 200 }],
        });
    });

    it('lists every problem at once', () => {
        try {
            validateOwnRecipe({
                title: 'x'.repeat(81),
                steps: [
                    { title: 'a', setting: { time: 0, speed: 11, temperature: 140 } },
                    { title: '' },
                    { title: 'b', setting: { time: 60, speed: 1, reverse: 'ja' } },
                ],
            });
            expect.fail('should throw');
        } catch (err) {
            expect(err).to.be.instanceOf(OwnRecipeError);
            const p = (err as OwnRecipeError).problems.join(' | ');
            for (const part of [
                'title longer',
                'time must',
                'speed must',
                'temperature must',
                'step 2: title',
                'reverse',
            ]) {
                expect(p).to.contain(part);
            }
        }
    });

    it('rejects garbage', () => {
        expect(() => validateOwnRecipe(null)).to.throw(OwnRecipeError);
        expect(() => validateOwnRecipe({ title: 'x', steps: [] })).to.throw(/at least one step/);
        expect(() =>
            validateOwnRecipe({ title: 'x', nutrientsPerServing: { sugar: 3, fat: -1 }, steps: [{ title: 'a' }] }),
        ).to.throw(/sugar unknown.*fat must/);
        expect(() => validateOwnRecipe({ title: 'x', steps: [{ title: 'a', setting: { weight: -1 } }] })).to.throw(
            /weight/,
        );
    });

    it('readable preview', () => {
        const t = previewRecipe(KIRSCH);
        expect(t).to.contain('# Kirschragout mit ganzen Kirschen');
        expect(t).to.contain('- 350 g Sauerkirschen');
        expect(t).to.contain('2. 350 g Kirschsaft in den Mixbehälter einwiegen.  [Waage 350 g]');
        expect(t).to.contain('12. Kirschen schonend erwärmen  [3 Min. / 90 °C / Stufe 1 / Linkslauf]');
        expect(describeSetting({ time: 90, speed: 2 })).to.equal('1 Min. 30 Sek. / Stufe 2');
        expect(describeSetting({ weight: 50 })).to.equal('Waage 50 g');
    });
});

describe('own recipe upload (RecipeClient)', () => {
    const respond = (status: number, body: unknown): Promise<Response> =>
        Promise.resolve(new Response(JSON.stringify(body), { status }));
    const make = (fetchFn: FetchFn): RecipeClient =>
        new RecipeClient(
            fetchFn,
            () => Promise.resolve('JWT'),
            'de-DE',
            () => Promise.resolve(),
        );

    it('creates a draft with POST and returns id and status', async () => {
        const calls: { url: string; init: RequestInit }[] = [];
        const c = make((url, init) => {
            calls.push({ url: String(url), init: init! });
            return respond(200, { code: 0, data: { recipe: { id: 4711, status: 'draft' } } });
        });
        const res = await c.createOwnRecipe(buildRecipePayload(KIRSCH));
        expect(res).to.deep.equal({ id: 4711, status: 'draft' });
        expect(calls[0].url).to.equal('https://mc-api.tecpal.com/api/v3/auth/user/recipes/');
        expect(calls[0].init.method).to.equal('POST');
        expect((calls[0].init.headers as any)['content-type']).to.equal('application/json');
        expect(JSON.parse(calls[0].init.body as string).title).to.equal(KIRSCH.title);
    });

    it('loads an own (unpublished) recipe from the own-recipes endpoint after HTTP 409', async () => {
        const urls: string[] = [];
        const c = make(url => {
            urls.push(String(url));
            if (String(url).includes('/api/v2/')) {
                return respond(409, { code: 409, message: 'Recipe is not published' });
            }
            return respond(200, { code: 0, data: { id: 7, servingSizes: [{ id: 2, steps: [{ description: 'A' }] }] } });
        });
        const r = await c.get(7);
        expect(r.servingSizes[0].steps[0].description).to.equal('A');
        expect(urls[1]).to.equal('https://mc-api.tecpal.com/api/v3/auth/user/recipes/7');
    });

    it('reports server errors with the reason, without token', async () => {
        const c = make(() => respond(422, { code: 1001, message: 'invalid', data: { title: 'too long' } }));
        const err = await c.createOwnRecipe({}).catch(e => e);
        expect(err).to.be.instanceOf(McNetworkError);
        expect(err.message).to.contain('HTTP 422 invalid').and.contain('too long').and.not.contain('JWT');
        const c2 = make(() => respond(200, { code: 5, message: 'nope' }));
        expect((await c2.createOwnRecipe({}).catch(e => e)).message).to.contain('nope');
    });

    it('update keeps ids, status and image of the stored recipe', async () => {
        const calls: { method: string; body?: any }[] = [];
        const c = make((_url, init) => {
            calls.push({ method: init!.method!, body: init!.body ? JSON.parse(init!.body as string) : undefined });
            if (init!.method === 'GET') {
                return respond(200, {
                    data: {
                        recipe: {
                            id: 9,
                            status: 'private-publish',
                            detailsImage: {
                                landscapeMedia: { id: 3, url: 'u', isAiGenerated: true },
                                portraitMedia: null,
                            },
                            categories: [{ id: 21, name: 'Desserts' }],
                            servingSizes: [{ id: 55, ingredientGroups: [{ id: 66 }] }],
                        },
                    },
                });
            }
            return respond(200, { data: { recipe: { id: 9, status: 'private-publish' } } });
        });
        const res = await c.updateOwnRecipe(9, buildRecipePayload(KIRSCH));
        expect(res).to.deep.equal({ id: 9, status: 'private-publish' });
        const put = calls[1].body;
        expect(calls.map(x => x.method)).to.deep.equal(['GET', 'PUT']);
        expect(put.status).to.equal('private-publish');
        expect(put.detailsImage).to.deep.equal({
            portraitMediaId: null,
            landscapeMediaId: 3,
            portraitIsAiGenerated: false,
            landscapeIsAiGenerated: true,
        });
        expect(put.categoryIds).to.deep.equal([21]);
        expect(put.servingSizes[0].id).to.equal(55);
        expect(put.servingSizes[0].ingredientGroups[0].id).to.equal(66);
        expect(put.servingSizes[0].ingredientGroups[0].ingredients[0].ingredientGroupId).to.equal(66);
    });

    it('lists own recipes', async () => {
        const c = make(url => {
            expect(String(url)).to.contain('api/v3/auth/user/recipes?size=50');
            return respond(200, { data: { recipes: [{ id: 1, title: 'A', status: 'draft' }] } });
        });
        expect(await c.listOwnRecipes()).to.deep.equal([{ id: 1, title: 'A', status: 'draft' }]);
    });
});
