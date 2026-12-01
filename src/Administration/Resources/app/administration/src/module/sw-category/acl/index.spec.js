/**
 * @sw-package discovery
 */
import PrivilegesService from 'src/app/service/privileges.service';

describe('src/module/sw-category/acl', () => {
    beforeAll(async () => {
        Shopwell.Application.addServiceProvider('privileges', () => new PrivilegesService());

        await import('src/module/sw-media/acl');
        await import('./index');
    });

    it('lets the category viewer read the sales channel domains of the SEO tab', () => {
        const privileges = Shopwell.Service('privileges').getPrivilegesForAdminPrivilegeKeys(['category.viewer']);

        expect(privileges).toEqual(expect.arrayContaining(['category.viewer', 'sales_channel_domain:read']));
    });
});
