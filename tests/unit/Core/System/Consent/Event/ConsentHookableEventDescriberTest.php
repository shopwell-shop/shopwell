<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\System\Consent\Event;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Webhook\Hookable\HookableEventDescription;
use Shopwell\Core\System\Consent\ConsentDefinitionRegistry;
use Shopwell\Core\System\Consent\Event\ConsentHookableEventDescriber;
use Shopwell\Tests\Unit\Core\System\Consent\TestDefinition;

/**
 * @internal
 */
#[Package('data-services')]
#[CoversClass(ConsentHookableEventDescriber::class)]
class ConsentHookableEventDescriberTest extends TestCase
{
    public function testResolveReturnsConsentWebhookPrivileges(): void
    {
        $resolver = new ConsentHookableEventDescriber(new ConsentDefinitionRegistry([
            new TestDefinition('system_consent', 'system'),
            new TestDefinition('user_consent', 'admin_user'),
        ]));

        static::assertEquals([
            new HookableEventDescription('consent.system_consent.accepted', 'Fires when the system_consent consent is accepted.', ['consent:system_consent:read']),
            new HookableEventDescription('consent.system_consent.revoked', 'Fires when the system_consent consent is revoked.', ['consent:system_consent:read']),
            new HookableEventDescription('consent.user_consent.accepted', 'Fires when the user_consent consent is accepted.', ['consent:user_consent:read']),
            new HookableEventDescription('consent.user_consent.revoked', 'Fires when the user_consent consent is revoked.', ['consent:user_consent:read']),
        ], $resolver->describe());
    }
}
