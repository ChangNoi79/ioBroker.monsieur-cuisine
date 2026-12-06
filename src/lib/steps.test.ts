/**
 * Tests ported from ha-monsieur-cuisine tests/test_steps.py (MIT, Copyright (c) 2026 MrVain74).
 * The recipe mimics "Kartoffeln kochen" (id 57325): three serving sizes with 8/8/7 steps,
 * ids 1–3 (not the amount 4/2/6), last step with empty description.
 */
import { expect } from 'chai';
import { chooseServingSize, cleanText, findStep, readSteps, stepInfo, stepText } from './steps';

function step(nr: number, text: string, name?: string): Record<string, unknown> {
    return { step: nr, order: nr - 1, description: text, name: name ?? `Titel ${nr}` };
}

const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);

const RECIPE = {
    id: 57325,
    name: 'Kartoffeln kochen',
    defaultServingSizeId: 1,
    servingSizes: [
        { id: 1, amount: 4, steps: [...range(1, 7).map(n => step(n, `Text ${n}`)), step(8, '', 'Dampfgaren')] },
        { id: 2, amount: 2, steps: range(1, 8).map(n => step(n, `Zwei ${n}`)) },
        { id: 3, amount: 6, steps: range(1, 7).map(n => step(n, `Sechs ${n}`)) },
    ],
};

describe('serving size', () => {
    it('reported size wins', () => {
        for (const id of [1, 2, 3]) {
            expect(chooseServingSize(RECIPE, id)?.id).to.equal(id);
        }
    });
    it('falls back to the default, then the first', () => {
        expect(chooseServingSize(RECIPE, undefined)?.id).to.equal(1);
        expect(chooseServingSize(RECIPE, 99)?.id).to.equal(1);
        expect(chooseServingSize({ servingSizes: [{ id: 7 }, { id: 8 }] }, undefined)?.id).to.equal(7);
        expect(chooseServingSize({}, 1)).to.equal(undefined);
    });
    it('id is not the amount', () => {
        expect(chooseServingSize(RECIPE, 2)?.amount).to.equal(2);
        expect(chooseServingSize(RECIPE, 3)?.amount).to.equal(6);
    });
    it('step count depends on the serving size', () => {
        expect(readSteps(RECIPE, 1)).to.have.length(8);
        expect(readSteps(RECIPE, 2)).to.have.length(8);
        expect(readSteps(RECIPE, 3)).to.have.length(7);
    });
});

describe('step text', () => {
    it('description, else name', () => {
        expect(stepText(step(1, 'Kartoffeln waschen'))).to.equal('Kartoffeln waschen');
        expect(stepText({ description: '   ', name: 'Dampfgaren' })).to.equal('Dampfgaren');
        expect(stepText({ description: '', name: '' })).to.equal(undefined);
        expect(stepText({})).to.equal(undefined);
    });
    it('collapses whitespace and strips HTML', () => {
        expect(stepText({ description: 'zwei\n  Zeilen' })).to.equal('zwei Zeilen');
        expect(cleanText('<p>Zwiebel <b>schälen</b>&nbsp;&amp; würfeln</p><br/>dann')).to.equal(
            'Zwiebel schälen & würfeln dann',
        );
    });
});

describe('find step', () => {
    it('stepIndex is 1-based', () => {
        const steps = readSteps(RECIPE, 1);
        expect(findStep(steps, 8)?.name).to.equal('Dampfgaren');
        expect(findStep(steps, 1)?.description).to.equal('Text 1');
    });
    it('falls back to order, then position', () => {
        expect(
            findStep(
                [
                    { order: 0, description: 'A' },
                    { order: 1, description: 'B' },
                ],
                2,
            )?.description,
        ).to.equal('B');
        expect(findStep([{ description: 'A' }, { description: 'B' }], 2)?.description).to.equal('B');
    });
    it('unmatched numbers', () => {
        for (const nr of [0, undefined, 99]) {
            expect(findStep(readSteps(RECIPE, 1), nr)).to.equal(undefined);
        }
    });
});

describe('stepInfo', () => {
    it('own recipes: title as name and as text fallback', () => {
        const own = { servingSizes: [{ id: 5, steps: [{ order: 0, title: 'Soße aufkochen', description: '' }] }] };
        expect(stepInfo(own, 1, 1)).to.deep.equal({ totalSteps: 1, text: 'Soße aufkochen', name: 'Soße aufkochen' });
    });
    it('everything for the states', () => {
        expect(stepInfo(RECIPE, 1, 8)).to.deep.equal({
            totalSteps: 8,
            text: 'Dampfgaren',
            name: 'Dampfgaren',
            servingSize: 4,
        });
        expect(stepInfo(RECIPE, 3, 7)).to.include({ totalSteps: 7, text: 'Sechs 7' });
        expect(stepInfo(undefined, 1, 3)).to.deep.equal({});
        expect(stepInfo(RECIPE, 1, 99)).to.deep.equal({ totalSteps: 8, servingSize: 4 });
    });
});
