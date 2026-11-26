<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\System\Consent\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\AdminApiTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\IntegrationTestBehaviour;
use Symfony\Component\HttpFoundation\Response;

/**
 * @internal
 */
#[Package('data-services')]
class ConsentControllerTest extends TestCase
{
    use AdminApiTestBehaviour;
    use IntegrationTestBehaviour;

    public function testFetchConsentsRequiresAuthentication(): void
    {
        $browser = $this->getBrowser(false);
        $browser->request('GET', '/api/consents');

        static::assertSame(Response::HTTP_UNAUTHORIZED, $browser->getResponse()->getStatusCode());
    }

    public function testAcceptConsentRequiresAuthentication(): void
    {
        $browser = $this->getBrowser(false);
        $browser->request('POST', '/api/consents/accept', content: '{ "consent": "test-api-consent" }');

        static::assertSame(Response::HTTP_UNAUTHORIZED, $browser->getResponse()->getStatusCode());
    }

    public function testAcceptConsentRequiresConsentParameter(): void
    {
        $browser = $this->getBrowser(true);
        $browser->request('POST', '/api/consents/accept', content: '{}');

        static::assertSame(Response::HTTP_NOT_FOUND, $browser->getResponse()->getStatusCode());
    }

    #[DataProvider('removedUsageDataConsents')]
    public function testRemovedUsageDataConsentCannotBeAccepted(string $consent): void
    {
        $browser = $this->getBrowser(true);
        $browser->jsonRequest('POST', '/api/consents/accept', [
            'consent' => $consent,
        ]);

        static::assertSame(Response::HTTP_NOT_FOUND, $browser->getResponse()->getStatusCode());
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function removedUsageDataConsents(): iterable
    {
        yield 'shop entity data' => ['backend_data'];
        yield 'Administration usage analytics' => ['product_analytics'];
    }

    public function testRevokeConsentRequiresAuthentication(): void
    {
        $browser = $this->getBrowser(false);
        $browser->request('POST', '/api/consents/revoke', content: '{ "consent": "test-api-consent" }');

        static::assertSame(Response::HTTP_UNAUTHORIZED, $browser->getResponse()->getStatusCode());
    }

    public function testRevokeConsentRequiresConsentParameter(): void
    {
        $browser = $this->getBrowser(true);
        $browser->request('POST', '/api/consents/revoke', content: '{}');

        static::assertSame(Response::HTTP_NOT_FOUND, $browser->getResponse()->getStatusCode());
    }
}
