const path = require('path');
const { expect } = require('chai');
const { tests } = require('@iobroker/testing');

const NS = 'monsieur-cuisine.0';
const DEVICE = `${NS}.MC3_0_test01`;

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('update of an existing installation while the appliance is off', getHarness => {
            let harness;
            before(async function () {
                this.timeout(60000);
                harness = getHarness();
                const state = (name, role, type) => ({
                    type: 'state',
                    common: { name, role, type, read: true, write: false },
                    native: {},
                });
                // objects as created by 0.2.0
                await harness.objects.setObjectAsync(DEVICE, {
                    type: 'device',
                    common: { name: 'Kitchen' },
                    native: {},
                });
                await harness.objects.setObjectAsync(
                    `${DEVICE}.status.remainingTime`,
                    state({ en: 'Remaining time', de: 'Restzeit' }, 'value.interval', 'number'),
                );
                await harness.objects.setObjectAsync(
                    `${NS}.info.connection`,
                    state(
                        { en: 'Cloud live stream connected', de: 'Cloud-Livestream verbunden' },
                        'indicator.connected',
                        'boolean',
                    ),
                );
                await harness.objects.setObjectAsync(
                    `${NS}.info.loginRequired`,
                    state('My own name', 'indicator.maintenance', 'boolean'),
                );
                await harness.startAdapterAndWait();
                // info.unreach is written right after the objects were updated
                for (let i = 0; i < 100 && !(await harness.states.getStateAsync(`${DEVICE}.info.unreach`)); i++) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                }
            });

            it('creates new states and updates existing ones', async () => {
                const unreach = await harness.objects.getObjectAsync(`${DEVICE}.info.unreach`);
                expect(unreach?.common.role).to.equal('indicator.maintenance.unreach');
                expect((await harness.states.getStateAsync(`${DEVICE}.info.unreach`))?.val).to.equal(true);
                const remaining = await harness.objects.getObjectAsync(`${DEVICE}.status.remainingTime`);
                expect(remaining.common.role).to.equal('value.timer');
                expect(Object.keys(remaining.common.name)).to.have.length(11);
            });

            it('adds missing languages to info.*, but keeps names set by the user', async () => {
                const connection = await harness.objects.getObjectAsync(`${NS}.info.connection`);
                expect(Object.keys(connection.common.name)).to.have.length(11);
                const login = await harness.objects.getObjectAsync(`${NS}.info.loginRequired`);
                expect(login.common.name).to.equal('My own name');
                expect((await harness.objects.getObjectAsync(DEVICE)).common.name).to.equal('Kitchen');
            });
        });
    },
});
