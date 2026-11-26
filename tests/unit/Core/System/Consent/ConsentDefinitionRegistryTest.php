<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\System\Consent;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\System\Consent\ConsentDefinitionRegistry;
use Shopwell\Core\System\Consent\ConsentException;

/**
 * @internal
 */
#[Package('data-services')]
#[CoversClass(ConsentDefinitionRegistry::class)]
class ConsentDefinitionRegistryTest extends TestCase
{
    public function testAllReturnsDefinitionsKeyedByName(): void
    {
        $systemConsent = new TestDefinition('system_consent', 'system');
        $userConsent = new TestDefinition('user_consent', 'admin_user');
        $registry = new ConsentDefinitionRegistry([$systemConsent, $userConsent]);

        static::assertSame([
            'system_consent' => $systemConsent,
            'user_consent' => $userConsent,
        ], $registry->all());
    }

    public function testGetReturnsDefinitionByName(): void
    {
        $systemConsent = new TestDefinition('system_consent', 'system');
        $registry = new ConsentDefinitionRegistry([$systemConsent]);

        static::assertSame($systemConsent, $registry->get('system_consent'));
    }

    public function testGetThrowsIfDefinitionDoesNotExist(): void
    {
        $registry = new ConsentDefinitionRegistry([]);

        $this->expectExceptionObject(ConsentException::notFound('system_consent'));

        $registry->get('system_consent');
    }
}
