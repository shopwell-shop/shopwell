<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Api;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormEntryLoader;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormSubmissionService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestStore;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Form\FormSubmissionDraftStore;
use Shopwell\Core\Framework\Form\PublishedFormRegistry;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseHelper\TestUser;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\_fixtures\ApprovalRuntimeFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\Filesystem\Filesystem;
use Symfony\Component\Lock\LockFactory;
use Symfony\Component\Lock\Store\FlockStore;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalFormEntryTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use KernelTestBehaviour;

    public function testTwoEntriesAssignDifferentReviewersUsingTheSamePublishedForm(): void
    {
        $kernel = static::getContainer();
        $connection = $kernel->get(Connection::class);
        $filesystem = new Filesystem();
        $directory = sys_get_temp_dir() . '/form-entries-' . Uuid::randomHex();
        try {
            $catalog = $kernel->get(PublishedFormRegistry::class);
            $formId = 'urn:shopwell:form:transfer:1.0.0';
            $entries = new ApprovalBusinessTypeRegistry([
                new ApprovalFormEntryLoader($catalog, $formId, 'approval:transfer', '1.0.0', 'sw-approval-flow.transferForm.title'),
                new ApprovalFormEntryLoader($catalog, $formId, 'regional:transfer', '1.0.0', 'regional.transfer.title'),
            ]);
            $runtime = ApprovalRuntimeFixture::container($kernel, PublicationFixture::writeManifest($filesystem, $directory));
            $runtime->set(ApprovalBusinessTypeRegistry::class, $entries);
            $forms = new ApprovalFormSubmissionService(
                $entries,
                $kernel->get(ApprovalBindingStore::class),
                $runtime->get(ApprovalRequestService::class),
                $kernel->get(ApprovalRequestStore::class),
                new LockFactory(new FlockStore($directory)),
                new FormSubmissionDraftStore($connection),
            );
            $employee = Context::createDefaultContext(new AdminApiSource(TestUser::createNewTestUser($connection)->getUserId()));
            $releases = [];
            $schemas = [];
            foreach (['approval:transfer', 'regional:transfer'] as $type) {
                $reviewer = TestUser::createNewTestUser($connection)->getUserId();
                $graph = str_replace(
                    ['"formSchemaRef": "payment:transfer"', 'payment:transfer', 'finance-user'],
                    ['"formSchemaRef": "' . $formId . '"', $type, $reviewer],
                    GraphFixture::json(),
                );
                $release = ApprovalRuntimeFixture::publish($kernel, $runtime, $graph);
                $runtime->get(ApprovalBindingService::class)->activateRelease($type, '1.0.0', $release, 0, 0, Context::createDefaultContext());
                $binding = $forms->active($type, '1.0.0', $employee);
                $request = $forms->submit($type, '1.0.0', $binding->getId(), Uuid::randomHex(), (object) [
                    'amount' => 10000, 'currency' => 'CNY', 'recipient' => 'Lin', 'purpose' => 'Supplies',
                ], $employee);
                static::assertSame(Uuid::fromHexToBytes($reviewer), $connection->fetchOne(
                    'SELECT t.assignee_id FROM approval_flow_task t INNER JOIN approval_flow_execution e ON e.id = t.execution_id WHERE e.instance_id = :instance',
                    ['instance' => Uuid::fromHexToBytes($request->getInstanceId())],
                ));
                $schemas[] = $binding->getFormSchema();
                $releases[] = $binding->getReleaseId();
            }
            static::assertSame($schemas[0], $schemas[1]);
            static::assertNotSame($releases[0], $releases[1]);
        } finally {
            $filesystem->remove($directory);
        }
    }
}
