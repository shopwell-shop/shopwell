<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\System\Consent;

use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\IntegrationTestBehaviour;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\Consent\ConsentDefinition;
use Shopwell\Core\System\Consent\ConsentRepository;
use Shopwell\Core\System\Consent\ConsentScope;
use Shopwell\Core\System\Consent\ConsentStatus;
use Shopwell\Core\System\Consent\DTO\ConsentStateRecord;

/**
 * @internal
 */
#[Package('data-services')]
class ConsentRepositoryTest extends TestCase
{
    use IntegrationTestBehaviour;

    private ConsentRepository $repository;

    protected function setUp(): void
    {
        $this->repository = $this->getContainer()->get(ConsentRepository::class);
    }

    public function testUpdateConsentState(): void
    {
        $userConsent = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($userConsent, $userId, ConsentStatus::ACCEPTED, $userId, '2026-02-01');

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame($userId, $states[0]->identifier);
        static::assertSame(ConsentStatus::ACCEPTED, $states[0]->status);
        static::assertSame($userConsent->getName(), $states[0]->name);
        static::assertSame('2026-02-01', $states[0]->revision);
    }

    public function testUpdateSystemConsentState(): void
    {
        $systemConsent = new RepositoryTestConsent('system_consent', ConsentScope\System::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($systemConsent, 'system', ConsentStatus::ACCEPTED, $userId);

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame('system', $states[0]->identifier);
        static::assertSame(ConsentStatus::ACCEPTED, $states[0]->status);
        static::assertSame('system_consent', $states[0]->name);
    }

    public function testUpdateConsentStateUpdatesExisting(): void
    {
        $tracking = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::ACCEPTED, $userId, '1.0.0');

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame($userId, $states[0]->identifier);
        static::assertSame(ConsentStatus::ACCEPTED, $states[0]->status);
        static::assertSame('1.0.0', $states[0]->revision);

        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::REVOKED, $userId);

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame($userId, $states[0]->identifier);
        static::assertSame(ConsentStatus::REVOKED, $states[0]->status);
        static::assertNull($states[0]->revision);
    }

    public function testRevokeConsentStateClearsPassedRevision(): void
    {
        $tracking = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::REVOKED, $userId, '2.0.0');

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);
        static::assertSame(ConsentStatus::DECLINED, $states[0]->status);
        static::assertNull($states[0]->revision);
    }

    public function testInitializesRevokedConsentsWithDeclinedState(): void
    {
        $tracking = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::REVOKED, $userId);

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame($userId, $states[0]->identifier);
        static::assertSame(ConsentStatus::DECLINED, $states[0]->status);
    }

    public function testDoesNotOverrideDeclinedStateWithRevokedState(): void
    {
        $tracking = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::REVOKED, $userId);
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::REVOKED, $userId);

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame($userId, $states[0]->identifier);
        static::assertSame(ConsentStatus::DECLINED, $states[0]->status);
    }

    public function testSetsRevokedStateIfStateWasAccepted(): void
    {
        $tracking = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);

        $userId = $this->createUser('test-user');
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::ACCEPTED, $userId);
        $this->repository->updateConsentState($tracking, $userId, ConsentStatus::REVOKED, $userId);

        $states = $this->repository->fetchAllConsentStates();

        static::assertCount(1, $states);

        static::assertSame('test-user', $states[0]->actor);
        static::assertSame($userId, $states[0]->identifier);
        static::assertSame(ConsentStatus::REVOKED, $states[0]->status);
    }

    public function testFetchAllConsentStates(): void
    {
        $userConsent = new RepositoryTestConsent('user_consent', ConsentScope\AdminUser::NAME);
        $systemConsent = new RepositoryTestConsent('system_consent', ConsentScope\System::NAME);

        $user1 = $this->createUser('first-user');
        $this->repository->updateConsentState($systemConsent, 'system', ConsentStatus::ACCEPTED, $user1);

        $user2 = $this->createUser('second-user');
        $this->repository->updateConsentState($userConsent, $user2, ConsentStatus::REVOKED, $user2);

        $result = $this->repository->fetchAllConsentStates();

        static::assertCount(2, $result);
        static::assertContainsOnlyInstancesOf(ConsentStateRecord::class, $result);

        static::assertSame('system_consent', $result[0]->name);
        static::assertSame('system', $result[0]->identifier);
        static::assertSame('first-user', $result[0]->actor);
        static::assertSame(ConsentStatus::ACCEPTED, $result[0]->status);

        static::assertSame($userConsent->getName(), $result[1]->name);
        static::assertSame($user2, $result[1]->identifier);
        static::assertSame('second-user', $result[1]->actor);
        static::assertSame(ConsentStatus::DECLINED, $result[1]->status);
    }

    private function createUser(string $name): string
    {
        $userId = Uuid::randomHex();
        $userRepo = $this->getContainer()->get('user.repository');

        $userRepo->create([
            [
                'id' => $userId,
                'username' => $name,
                'name' => 'Test User',
                'email' => $name . '@example.com',
                'password' => 'shopwell',
                'locale' => [
                    'code' => 'zh-CN-' . $name,
                    'name' => 'Test Locale',
                    'territory' => 'Test Territory',
                ],
                'title' => null,
                'admin' => true,
            ],
        ], Context::createDefaultContext());

        return $userId;
    }
}

/**
 * @internal
 */
readonly class RepositoryTestConsent implements ConsentDefinition
{
    public function __construct(
        private string $name,
        private string $scopeName,
    ) {
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function getScopeName(): string
    {
        return $this->scopeName;
    }

    public function getSince(): \DateTimeImmutable
    {
        return new \DateTimeImmutable('2025-12-12');
    }

    public function getRequiredPermissions(): array
    {
        return [];
    }

    public function getLatestRevision(): ?string
    {
        return null;
    }
}
