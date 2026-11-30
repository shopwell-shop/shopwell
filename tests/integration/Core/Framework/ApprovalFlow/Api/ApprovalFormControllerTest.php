<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Api;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormCompletedEvent;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoice;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoiceSet;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionColumnSum;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionDate;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionPresence;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionScalar;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalDesignCatalog;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestStore;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResult;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultEntity;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultHandlerRegistry;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Filter\EqualsFilter;
use Shopwell\Core\Framework\Form\Design\FormDesignStore;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\AdminFunctionalTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\EnvTestBehaviour;
use Shopwell\Core\Framework\Test\TestCaseHelper\TestUser;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\Test\Integration\EventDispatcher\EventHookDispatcher;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Publication\_fixtures\PublicationFixture;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalFormControllerTest extends TestCase
{
    use AdminFunctionalTestBehaviour;
    use EnvTestBehaviour;

    private const FORMS = '/api/_action/approval-flow/forms';

    private const PATH = '/api/_action/approval-flow/forms/approval:transfer/1.0.0';

    private string $directory;

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir() . '/form-submission-' . Uuid::randomHex();
        $manifest = PublicationFixture::writeManifest(new Filesystem(), $this->directory, [
            ConditionNodeCompiler::class,
            ConditionNodeExecutor::class,
            ConditionChoice::class,
            ConditionChoiceSet::class,
            ConditionColumnSum::class,
            ConditionDate::class,
            ConditionPresence::class,
            ConditionScalar::class,
        ]);
        $this->setEnvVars(['APPROVAL_FLOW_ARTIFACT_MANIFEST' => $manifest]);
    }

    protected function tearDown(): void
    {
        (new Filesystem())->remove($this->directory);
    }

    public function testSubmissionRequiresAnEnabledEntryAndItsOwnPrivilege(): void
    {
        $browser = $this->getBrowser(permissions: ['approval_flow:access']);
        $browser->request('GET', self::PATH);
        static::assertSame(403, $browser->getResponse()->getStatusCode());

        $browser->request('GET', self::FORMS);
        static::assertSame(403, $browser->getResponse()->getStatusCode());

        $this->resetBrowser();
        $browser = $this->getBrowser(permissions: ['approval_flow:submit']);
        $browser->request('GET', self::PATH);
        static::assertSame(404, $browser->getResponse()->getStatusCode());
        $browser->jsonRequest('PUT', '/api/_action/approval-flow/forms/payment:transfer/1.0.0/submissions/' . Uuid::randomHex(), [
            'bindingId' => Uuid::randomHex(), 'values' => ['amount' => 1200],
        ]);
        static::assertSame(422, $browser->getResponse()->getStatusCode());
    }

    public function testDesignedFormKeepsTheActivatedVersionWhenANewerVersionIsPublished(): void
    {
        $container = static::getContainer();
        $context = Context::createDefaultContext();
        $forms = $container->get(FormDesignStore::class);
        $catalog = $container->get(ApprovalDesignCatalog::class);
        $id = Uuid::randomHex();
        $type = 'form:design-' . $id;
        $key = $type . '@1.0.0';
        $options = ['options' => [['value' => 'annual', 'label' => 'Annual leave'], ['value' => 'medical', 'label' => 'Medical leave'], ['value' => 'unpaid', 'label' => 'Unpaid leave']]];
        $design = ['name' => 'Leave request', 'rows' => [
            [['key' => 'category', 'kind' => 'singleChoice', 'label' => 'Category', 'required' => true, 'settings' => $options]],
            [['key' => 'medicalNotes', 'kind' => 'string', 'label' => 'Medical notes', 'required' => true, 'visibleWhen' => ['source' => 'category', 'equals' => 'medical']]],
            [['key' => 'departure', 'kind' => 'date', 'label' => 'Departure', 'required' => false]],
            [['key' => 'requiresSeal', 'kind' => 'boolean', 'label' => 'Requires seal', 'required' => false]],
            [['key' => 'sealNotes', 'kind' => 'string', 'label' => 'Seal notes', 'required' => true, 'visibleWhen' => ['source' => 'requiresSeal', 'equals' => true]]],
            [['key' => 'days', 'kind' => 'number', 'label' => 'Days', 'required' => false]],
            [['key' => 'categories', 'kind' => 'multiChoice', 'label' => 'Categories', 'required' => false, 'settings' => $options]],
        ]];
        $design['rows'][] = [['key' => 'expenses', 'kind' => 'lineItems', 'label' => 'Expenses', 'required' => false, 'settings' => [
            'columns' => [
                ['key' => 'date', 'kind' => 'date', 'label' => 'Expense date', 'required' => true],
                ['key' => 'purpose', 'kind' => 'string', 'label' => 'Purpose', 'required' => false],
                ['key' => 'units', 'kind' => 'integer', 'label' => 'Units', 'required' => true],
                ['key' => 'rate', 'kind' => 'number', 'label' => 'Rate', 'required' => true],
                ['key' => 'amount', 'kind' => 'number', 'label' => 'Amount', 'required' => true, 'showTotal' => true, 'productOf' => ['units', 'rate']],
            ],
        ]]];
        $design['sections'] = [['id' => 'reason', 'title' => 'Leave reason', 'rowCount' => 2], ['id' => 'details', 'title' => 'Details', 'rowCount' => 6]];
        $forms->save($id, 0, $design);
        static::assertNotContains($key, array_column($catalog->read()['businessTypes'], 'key'));
        $original = $forms->publish($id, 1);
        $entries = array_column($catalog->read()['businessTypes'], null, 'key');
        static::assertArrayHasKey('label', $entries[$key]);
        static::assertSame('Leave request', $entries[$key]['label']);
        static::assertSame($original->id, $entries[$key]['formSchemaId']);

        $employee = $this->getBrowser(permissions: ['approval_flow:submit', 'approval_flow:access']);
        $employee->request('GET', self::FORMS);
        static::assertJsonStringEqualsJsonString('{"data":[]}', (string) $employee->getResponse()->getContent());

        $reviewer = TestUser::createNewTestUser($container->get(Connection::class), [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access']);
        $graph = str_replace(
            ['"formSchemaRef": "payment:transfer"', 'payment:transfer', 'finance-user', '"fields": []'],
            ['"formSchemaRef": "' . $original->id . '"', $type, $reviewer->getUserId(), '"fields": [{"field": "form.category", "access": "readOnly", "required": false}]'],
            GraphFixture::json(),
        );
        $routedGraph = $this->withReviewBranches($graph);
        $drafts = $container->get(ApprovalDraftService::class);
        $draft = $drafts->create('Leave', $routedGraph, $context);
        $releases = $container->get(ApprovalReleaseService::class);
        $flow = $releases->publish($draft->definitionId, 1, $releases->preview($draft, 1), $context);
        $container->get(ApprovalBindingService::class)->activateRelease($type, '1.0.0', $flow->id, 0, 0, $context);

        $drafts->save($draft->definitionId, 1, str_replace('Medical review', 'Changed branch label', $routedGraph), $context);
        $design['rows'][7][0]['settings']['columns'][4]['productOf'] = ['units', 'units'];
        $design['sections'][0]['title'] = 'Updated leave reason';
        $design['rows'][0][0]['settings']['options'][0]['label'] = 'Paid time off';
        $design['rows'][1][0]['visibleWhen']['equals'] = 'annual';
        $forms->save($id, 1, $design);
        $updated = $forms->publish($id, 2);
        $entries = array_column($catalog->read()['businessTypes'], null, 'key');
        static::assertSame($updated->id, $entries[$type . '@2.0.0']['formSchemaId']);
        static::assertSame($original->id, $entries[$key]['formSchemaId']);

        $employee->request('GET', self::FORMS);
        static::assertJsonStringEqualsJsonString(
            json_encode(['data' => [['type' => $type, 'version' => '1.0.0', 'label' => 'Leave request', 'labelSnippet' => '']]], \JSON_THROW_ON_ERROR),
            (string) $employee->getResponse()->getContent(),
        );
        $path = '/api/_action/approval-flow/forms/' . $type . '/1.0.0';
        $employee->request('GET', $path);
        static::assertSame(200, $employee->getResponse()->getStatusCode());
        $active = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame($original->id, $active['schema']['$id']);
        $submit = $path . '/submissions/' . Uuid::randomHex();
        foreach ([
            ['category' => 'annual', 'expenses' => [['date' => '2028-02-29']]],
            ['category' => 'annual', 'expenses' => [['date' => '2028-02-30', 'units' => 1, 'rate' => 12]]],
            ['category' => 'annual', 'expenses' => [['date' => '2028-02-29', 'units' => 1, 'rate' => '12']]],
            ['category' => 'annual', 'expenses' => [['date' => '2028-02-29', 'units' => 1, 'rate' => 0, 'extra' => 'unknown']]],
            ['category' => 'other'],
            ['category' => 'medical'],
            ['category' => 'annual', 'requiresSeal' => true],
            ['category' => 'annual', 'requiresSeal' => true, 'sealNotes' => ''],
            ['category' => 'annual', 'categories' => ['annual', 'annual']],
            ['category' => 'annual', 'requiresSeal' => 'false'],
            ['category' => 'annual', 'requiresSeal' => 0],
        ] as $invalid) {
            $employee->jsonRequest('PUT', $submit, ['bindingId' => $active['bindingId'], 'values' => $invalid]);
            static::assertSame(422, $employee->getResponse()->getStatusCode());
        }
        $values = ['category' => 'annual', 'categories' => ['medical', 'annual'], 'expenses' => [
            ['date' => '2028-02-29', 'purpose' => 'Train ticket', 'units' => 2, 'rate' => 42.75, 'amount' => 85.5],
            ['date' => '2028-03-01', 'units' => 0, 'rate' => 42.75, 'amount' => 0],
        ]];
        $submitted = $values;
        unset($submitted['expenses'][0]['amount']);
        $submitted['expenses'][1]['amount'] = 9999;
        $employee->jsonRequest('PUT', $submit, ['bindingId' => $active['bindingId'], 'values' => $submitted + ['sealNotes' => 'Hidden answer', 'medicalNotes' => 'No longer applicable']]);
        static::assertSame(200, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
        $receipt = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $employee->jsonRequest('PUT', $submit, ['bindingId' => $active['bindingId'], 'values' => $values]);
        static::assertSame($receipt, json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR));
        $employee->request('GET', '/api/_action/approval-flow/requests/' . $receipt['requestId']);
        $detail = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertEquals($values, $detail['form']);
        static::assertSame(['start', 'route', 'review'], array_column($detail['executions'], 'nodeId'));
        $diagram = $detail['diagrams'][0];
        $nodes = array_column($diagram['nodes'], null, 'id');
        static::assertSame([$diagram['id']], array_values(array_unique(array_column($detail['executions'], 'diagramId'))));
        static::assertSame(['id' => 'medical', 'label' => 'Medical review'], $nodes['route']['branches'][0]);
        static::assertSame('Medical leave review', $nodes['review']['name']);
        static::assertNull($nodes['ordinary-review']['name']);
        static::assertSame('sw-approval-flow.node.approval', $nodes['review']['labelSnippet']);
        static::assertArrayHasKey('ordinary-review', $nodes);
        static::assertArrayNotHasKey('config', $nodes['route']);
        static::assertArrayNotHasKey('config', $nodes['review']);
        static::assertContains('route-medical', $diagram['takenConnections']);
        static::assertNotContains('route-fallback', $diagram['takenConnections']);
        foreach ([
            [[], 'missing-review'],
            [['category' => 'medical', 'medicalNotes' => 'Clinic appointment'], 'missing-review'],
            [['categories' => ['medical']], 'seal-review'],
            [['categories' => ['unpaid']], 'missing-review'],
            [['expenses' => [['date' => '2028-03-01', 'units' => 1, 'rate' => 0.1, 'amount' => 0.1], ['date' => '2028-03-02', 'units' => 1, 'rate' => 0.2, 'amount' => 0.2]]], 'review'],
            [['expenses' => [['date' => '2028-03-01', 'units' => 1, 'rate' => 0.29, 'amount' => 0.29]]], 'missing-review'],
            [['days' => 0], 'provided-review'],
            [['requiresSeal' => true, 'sealNotes' => 'Original needed'], 'seal-review'],
            [['requiresSeal' => false], 'standard-review'],
            [['days' => 2.499], 'provided-review'],
            [['days' => 2.5], 'review'],
            [['departure' => '2028-02-29'], 'review'],
            [['departure' => '2028-03-01'], 'missing-review'],
        ] as [$fields, $expectedNode]) {
            $input = $fields;
            if (isset($input['expenses'])) {
                $input['expenses'][0]['amount'] = 100000;
            }
            $employee->jsonRequest('PUT', $path . '/submissions/' . Uuid::randomHex(), [
                'bindingId' => $active['bindingId'],
                'values' => $input + ['category' => 'annual'],
            ]);
            static::assertSame(200, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
            $request = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
            $employee->request('GET', '/api/_action/approval-flow/requests/' . $request['requestId']);
            $requestDetail = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
            static::assertEquals($fields + ['category' => 'annual'], $requestDetail['form']);
            static::assertSame(['start', 'route', $expectedNode], array_column($requestDetail['executions'], 'nodeId'));
        }
        static::assertSame(['Leave reason', 'Details'], array_column($detail['formSections'], 'title'));
        static::assertSame(['category'], $detail['formSections'][0]['fields']);
        static::assertSame(['Annual leave'], $detail['formLabels']['form.category']['selectedLabels']);
        static::assertSame(['Medical leave', 'Annual leave'], $detail['formLabels']['form.categories']['selectedLabels']);

        static::assertSame(['Expense date', 'Purpose', 'Units', 'Rate', 'Amount'], array_column($detail['formLabels']['form.expenses']['columns'], 'label'));

        static::assertSame(['85.5'], array_column($detail['formLabels']['form.expenses']['columns'], 'total'));

        $handler = $container->get(ApprovalResultHandlerRegistry::class)->get($type, '1.0.0');
        static::assertSame($type, $handler->getType());
        static::assertSame('1.0.0', $handler->getVersion());

        $employee->request('GET', '/api/_action/approval-flow/forms/' . $type . '/2.0.0');
        static::assertSame(409, $employee->getResponse()->getStatusCode());

        $this->resetBrowser();
        $review = $this->getBrowser(authorized: false);
        $reviewer->authorizeBrowser($review);
        $review->request('GET', '/api/_action/approval-flow/requests/' . $receipt['requestId']);
        static::assertSame(200, $review->getResponse()->getStatusCode());
        $assigned = json_decode((string) $review->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame(['category' => 'annual'], $assigned['form']);
        static::assertArrayNotHasKey('form.expenses', $assigned['formLabels']);
        static::assertSame([['id' => 'reason', 'title' => 'Leave reason', 'fields' => ['category']]], $assigned['formSections']);
    }

    public function testRenamedDraftKeepsItsPrivateTitleWhenTheOwnerEditsAnswers(): void
    {
        $otherUser = TestUser::createNewTestUser(static::getContainer()->get(Connection::class), ['approval_flow:submit']);
        $this->activateTransferForm($otherUser->getUserId());
        $owner = $this->getBrowser(permissions: ['approval_flow:submit']);
        $owner->request('GET', self::PATH);
        $binding = json_decode((string) $owner->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $id = Uuid::randomHex();
        $save = self::PATH . '/drafts/' . $id;
        $list = '/api/_action/approval-flow/form-drafts';
        $draft = $list . '/' . $id;
        $payload = ['bindingId' => $binding['bindingId'], 'values' => ['recipient' => 'Lin']];
        $owner->jsonRequest('PUT', $save, $payload);
        $owner->jsonRequest('PUT', self::PATH . '/drafts/' . Uuid::randomHex(), $payload);

        $this->resetBrowser();
        $other = $this->getBrowser(authorized: false);
        $otherUser->authorizeBrowser($other);
        $other->jsonRequest('PATCH', $draft . '?revision=1', ['title' => 'Other employee']);
        static::assertSame(409, $other->getResponse()->getStatusCode());
        $owner->jsonRequest('PATCH', $draft . '?revision=1', ['title' => '   ']);
        static::assertSame(422, $owner->getResponse()->getStatusCode());
        $owner->jsonRequest('PATCH', $draft . '?revision=1', ['title' => ' Berlin ']);
        static::assertSame(204, $owner->getResponse()->getStatusCode());
        $owner->jsonRequest('PATCH', $draft . '?revision=1', ['title' => 'Munich']);
        static::assertSame(409, $owner->getResponse()->getStatusCode());

        $payload['values']['recipient'] = 'Chen';
        $owner->jsonRequest('PUT', $save, $payload + ['draftRevision' => 2]);
        $owner->request('GET', $draft);
        $current = json_decode((string) $owner->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('Berlin', $current['title']);
        static::assertSame(3, $current['revision']);
        static::assertSame('Chen', $current['values']['recipient']);
        $owner->request('GET', $list . '?term=Berlin');
        $filtered = json_decode((string) $owner->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame([$id], array_column($filtered['data'], 'id'));
    }

    public function testOnlyTheOwnerCanDeleteTheListedDraftRevision(): void
    {
        $otherUser = TestUser::createNewTestUser(static::getContainer()->get(Connection::class), ['approval_flow:submit']);
        $this->activateTransferForm($otherUser->getUserId());
        $owner = $this->getBrowser(permissions: ['approval_flow:submit']);
        $owner->request('GET', self::PATH);
        $binding = json_decode((string) $owner->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $id = Uuid::randomHex();
        $save = self::PATH . '/drafts/' . $id;
        $list = '/api/_action/approval-flow/form-drafts';
        $draft = $list . '/' . $id;
        $payload = ['bindingId' => $binding['bindingId'], 'values' => ['recipient' => 'Lin']];
        $owner->jsonRequest('PUT', $save, $payload);
        $owner->request('GET', $list);
        $page = json_decode((string) $owner->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame(1, $page['data'][0]['revision']);
        $owner->request('DELETE', $draft);
        static::assertSame(400, $owner->getResponse()->getStatusCode());

        $this->resetBrowser();
        $other = $this->getBrowser(authorized: false);
        $otherUser->authorizeBrowser($other);
        $other->request('DELETE', $draft . '?revision=1');
        static::assertSame(409, $other->getResponse()->getStatusCode());

        $payload['values']['recipient'] = 'Chen';
        $owner->jsonRequest('PUT', $save, $payload + ['draftRevision' => 1]);
        $owner->request('DELETE', $draft . '?revision=1');
        static::assertSame(409, $owner->getResponse()->getStatusCode());
        $owner->request('GET', $draft);
        $current = json_decode((string) $owner->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('Chen', $current['values']['recipient']);
        static::assertSame(2, $current['revision']);

        $owner->request('DELETE', $draft . '?revision=2');
        static::assertSame(204, $owner->getResponse()->getStatusCode());
        $owner->request('GET', $list);
        static::assertJsonStringEqualsJsonString('{"data":[],"meta":{"total":0}}', (string) $owner->getResponse()->getContent());
        $owner->jsonRequest('PUT', $save, $payload + ['draftRevision' => 2]);
        static::assertSame(409, $owner->getResponse()->getStatusCode());
    }

    public function testPersonalDraftIsPrivateAndConsumedOnlyBySuccessfulSubmission(): void
    {
        $connection = static::getContainer()->get(Connection::class);
        $otherUser = TestUser::createNewTestUser($connection, ['approval_flow:submit']);
        $this->activateTransferForm($otherUser->getUserId());
        $employee = $this->getBrowser(permissions: ['approval_flow:submit']);
        $employee->request('GET', self::PATH);
        $binding = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $id = Uuid::randomHex();
        $list = '/api/_action/approval-flow/form-drafts';
        $save = self::PATH . '/drafts/' . $id;
        $submit = self::PATH . '/submissions/' . $id;
        $partial = ['bindingId' => $binding['bindingId'], 'values' => ['recipient' => 'Lin']];
        $employee->jsonRequest('PUT', $save, $partial);
        static::assertSame(200, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
        $employee->jsonRequest('PUT', $save, $partial);
        static::assertJsonStringEqualsJsonString('{"revision":1}', (string) $employee->getResponse()->getContent());
        $employee->request('GET', $list . '?term=Transfer');
        $page = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame([$id], array_column($page['data'], 'id'));
        static::assertSame(1, $page['meta']['total']);
        static::assertSame(0, (int) $connection->fetchOne('SELECT COUNT(*) FROM approval_flow_instance'));
        $employee->jsonRequest('PUT', $submit, $partial + ['draftRevision' => 1]);
        static::assertSame(422, $employee->getResponse()->getStatusCode());

        $this->resetBrowser();
        $other = $this->getBrowser(authorized: false);
        $otherUser->authorizeBrowser($other);
        $other->request('GET', $list);
        static::assertJsonStringEqualsJsonString('{"data":[],"meta":{"total":0}}', (string) $other->getResponse()->getContent());
        $other->request('GET', $list . '/' . $id);
        static::assertSame(404, $other->getResponse()->getStatusCode());
        $other->jsonRequest('PUT', $save, $partial + ['draftRevision' => 1]);
        static::assertSame(409, $other->getResponse()->getStatusCode());

        $full = $partial;
        $full['values'] += ['amount' => 1250, 'currency' => 'CNY', 'purpose' => 'Equipment'];
        $other->jsonRequest('PUT', $submit, $full);
        static::assertSame(409, $other->getResponse()->getStatusCode());
        $employee->jsonRequest('PUT', $save, $full + ['draftRevision' => 1]);
        static::assertJsonStringEqualsJsonString('{"revision":2}', (string) $employee->getResponse()->getContent());
        $employee->jsonRequest('PUT', $save, $partial + ['draftRevision' => 1]);
        static::assertSame(409, $employee->getResponse()->getStatusCode());
        $employee->jsonRequest('PUT', $submit, $full + ['draftRevision' => 1]);
        static::assertSame(409, $employee->getResponse()->getStatusCode());

        $this->activateTransferForm($otherUser->getUserId(), bindingRevision: 1);
        $employee->request('GET', $list . '/' . $id);
        $draft = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertNotSame($full['bindingId'], $draft['bindingId']);
        static::assertEquals($full['values'], $draft['values']);
        $complete = ['bindingId' => $draft['bindingId'], 'values' => $draft['values'], 'draftRevision' => $draft['revision']];
        $employee->jsonRequest('PUT', $submit, $complete);
        static::assertSame(200, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
        $receipt = (string) $employee->getResponse()->getContent();
        $employee->jsonRequest('PUT', $submit, $complete);
        static::assertJsonStringEqualsJsonString($receipt, (string) $employee->getResponse()->getContent());
        $employee->jsonRequest('PUT', $save, $partial);
        static::assertSame(409, $employee->getResponse()->getStatusCode());
        $employee->request('GET', $list . '/' . $id);
        static::assertSame(404, $employee->getResponse()->getStatusCode());
        static::assertSame(1, (int) $connection->fetchOne('SELECT COUNT(*) FROM approval_flow_task'));
    }

    public function testEmployeeSubmitsOnceAndTheAssignedReviewerCompletesTheForm(): void
    {
        $container = static::getContainer();
        $connection = $container->get(Connection::class);
        $reviewer = TestUser::createNewTestUser($connection, [ApprovalInstanceService::DECIDE_PRIVILEGE, 'approval_flow:access']);
        $context = Context::createDefaultContext();
        $releaseId = $this->activateTransferForm($reviewer->getUserId());
        $bindings = $container->get(ApprovalBindingService::class);

        $employee = $this->getBrowser(permissions: ['approval_flow:access', 'approval_flow:submit']);
        $employee->request('GET', self::PATH);
        static::assertSame(200, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
        $active = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('urn:shopwell:form:transfer:1.0.0', $active['schema']['$id']);
        static::assertSame($releaseId, $active['releaseId']);

        $path = self::PATH . '/submissions/' . Uuid::randomHex();
        $payload = ['bindingId' => $active['bindingId'], 'values' => ['amount' => 1250, 'recipient' => 'Lin', 'currency' => 'CNY']];
        $employee->request('PUT', $path, server: ['CONTENT_TYPE' => 'application/json'], content: '{"bindingId":"' . $active['bindingId'] . '","values":{"amount":1e999}}');
        static::assertSame(422, $employee->getResponse()->getStatusCode());
        $employee->jsonRequest('PUT', $path, $payload);
        static::assertSame(422, $employee->getResponse()->getStatusCode());
        static::assertSame(0, (int) $connection->fetchOne('SELECT COUNT(*) FROM approval_flow_instance'));
        $payload['values']['purpose'] = 'Equipment';
        $employee->jsonRequest('PUT', $path, $payload);
        static::assertSame(200, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
        $receipt = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);

        $bindings->activateRelease('approval:transfer', '1.0.0', $releaseId, 1, 1, $context);
        $employee->jsonRequest('PUT', self::PATH . '/submissions/' . Uuid::randomHex(), $payload);
        static::assertSame(409, $employee->getResponse()->getStatusCode());
        $payload['values'] = array_reverse($payload['values'], true);
        $employee->jsonRequest('PUT', $path, $payload);
        static::assertSame($receipt, json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR));
        $payload['values']['amount'] = 9000;
        $employee->jsonRequest('PUT', $path, $payload);
        static::assertSame(409, $employee->getResponse()->getStatusCode());
        static::assertSame(1, (int) $connection->fetchOne('SELECT COUNT(*) FROM approval_flow_task'));

        $this->resetBrowser();
        $review = $this->getBrowser(authorized: false);
        $reviewer->authorizeBrowser($review);
        $detail = '/api/_action/approval-flow/requests/' . $receipt['requestId'];
        $employee->request('GET', $detail);
        $submitted = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame(1250, $submitted['form']['amount']);
        $review->request('GET', $detail);
        $assigned = json_decode((string) $review->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame([], $assigned['form']);
        $task = $assigned['tasks'][0];
        static::assertSame($reviewer->getUserId(), $task['assigneeId']);
        $review->jsonRequest('POST', '/api/_action/approval-flow/instances/' . $receipt['instanceId'] . '/tasks/' . $task['id'] . '/decide', [
            'commandId' => Uuid::randomHex(), 'expectedVersion' => 2, 'outcome' => 'approved',
        ]);
        static::assertSame(200, $review->getResponse()->getStatusCode(), (string) $review->getResponse()->getContent());
        $container->get(ApprovalInstanceService::class)->progress($receipt['instanceId'], $task['executionId'], Uuid::randomHex(), 3, $context);

        $completed = [];
        EventHookDispatcher::fromContainer($container)->on(ApprovalFormCompletedEvent::class, static function (ApprovalFormCompletedEvent $event) use (&$completed): void {
            $completed[] = [$event->requestId, $event->result->outcome->value];
        }, once: true);
        $result = $container->get('approval_flow_result.repository')->search((new Criteria())->addFilter(new EqualsFilter('instanceId', $receipt['instanceId'])), $context)->first();
        static::assertInstanceOf(ApprovalResultEntity::class, $result);
        static::assertSame('pending', $connection->fetchOne('SELECT status FROM approval_flow_outbox WHERE result_id = :id', ['id' => Uuid::fromHexToBytes($result->getId())]));
        $request = $container->get(ApprovalRequestStore::class)->read($receipt['requestId']);
        $container->get(ApprovalResultHandlerRegistry::class)->get($request->getBusinessType(), '1.0.0')->handle(
            new ApprovalResult($result->getId(), $result->getInstanceId(), $result->getReleaseId(), $result->getCommandId(), $result->getAggregateVersion(), $result->getOutcome(), $result->getFinishedAt()),
            $request,
            $context,
        );
        static::assertSame([[$receipt['requestId'], 'approved']], $completed);
        static::assertSame(0, (int) $connection->fetchOne('SELECT COUNT(*) FROM payment_transfer'));
    }

    public function testOnlyTheApplicantCanWithdrawAnOpenFormAndItsReasonIsVisibleToTheReviewer(): void
    {
        $permissions = ['approval_flow:access', 'approval_flow:submit'];
        $reviewer = TestUser::createNewTestUser(static::getContainer()->get(Connection::class), $permissions);
        $this->activateTransferForm($reviewer->getUserId());
        $employee = $this->getBrowser(permissions: $permissions);
        $employee->request('GET', self::PATH);
        $binding = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $employee->jsonRequest('PUT', self::PATH . '/submissions/' . Uuid::randomHex(), [
            'bindingId' => $binding['bindingId'],
            'values' => ['amount' => 250, 'recipient' => 'Lin', 'currency' => 'CNY', 'purpose' => 'Equipment'],
        ]);
        $receipt = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $detailUrl = '/api/_action/approval-flow/requests/' . $receipt['requestId'];
        $employee->request('GET', $detailUrl);
        $detail = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $action = '/api/_action/' . $detail['withdrawalAction']['path'];
        $employee->jsonRequest('POST', $action, ['reason' => ' ']);
        static::assertSame(400, $employee->getResponse()->getStatusCode());

        $this->resetBrowser();
        $review = $this->getBrowser(authorized: false);
        $reviewer->authorizeBrowser($review);
        $review->request('GET', $detailUrl);
        static::assertNull(json_decode((string) $review->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR)['withdrawalAction']);
        $reason = ['reason' => 'Wrong recipient'];
        $review->jsonRequest('POST', $action, $reason);
        static::assertSame(403, $review->getResponse()->getStatusCode());

        $employee->jsonRequest('POST', $action, $reason);
        static::assertSame(204, $employee->getResponse()->getStatusCode(), (string) $employee->getResponse()->getContent());
        $employee->jsonRequest('POST', $action, $reason);
        static::assertSame(204, $employee->getResponse()->getStatusCode());
        $employee->jsonRequest('POST', $action, ['reason' => 'Different reason']);
        static::assertSame(409, $employee->getResponse()->getStatusCode());
        $review->request('GET', $detailUrl);
        $detail = json_decode((string) $review->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('withdrawn', $detail['request']['status']);
        static::assertNull($detail['withdrawalAction']);
        static::assertSame($reason['reason'], $detail['withdrawal']['reason']);
        static::assertSame($detail['request']['aggregateVersion'], $detail['withdrawal']['aggregateVersion']);
        static::assertNotNull($detail['withdrawal']['withdrawnAt']);
        static::assertSame(['cancelled'], array_column($detail['tasks'], 'status'));
    }

    public function testResubmissionUsesTheCurrentBindingAndPreservesTheWithdrawnRequest(): void
    {
        $permissions = ['approval_flow:access', 'approval_flow:submit'];
        $reviewer = TestUser::createNewTestUser(static::getContainer()->get(Connection::class), $permissions);
        $this->activateTransferForm($reviewer->getUserId());
        $employee = $this->getBrowser(permissions: $permissions);
        $employee->request('GET', self::PATH);
        $binding = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $path = self::PATH . '/submissions/' . Uuid::randomHex();
        $values = ['amount' => 250, 'recipient' => 'Lin', 'currency' => 'CNY', 'purpose' => 'Equipment'];
        $employee->jsonRequest('PUT', $path, ['bindingId' => $binding['bindingId'], 'values' => $values]);
        $receipt = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        $detailUrl = '/api/_action/approval-flow/requests/' . $receipt['requestId'];
        $prepareUrl = $detailUrl . '/resubmission-form';
        $employee->request('GET', $prepareUrl);
        static::assertSame(404, $employee->getResponse()->getStatusCode());
        $employee->jsonRequest('POST', $path . '/withdraw', ['reason' => 'Correct amount']);
        static::assertSame(204, $employee->getResponse()->getStatusCode());

        $this->resetBrowser();
        $review = $this->getBrowser(authorized: false);
        $reviewer->authorizeBrowser($review);
        $review->request('GET', $detailUrl);
        $detail = json_decode((string) $review->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertFalse($detail['canResubmitForm']);
        $review->request('GET', $prepareUrl);
        static::assertSame(404, $review->getResponse()->getStatusCode());

        $newReviewer = TestUser::createNewTestUser(static::getContainer()->get(Connection::class), $permissions);
        $this->activateTransferForm($newReviewer->getUserId(), bindingRevision: 1);
        $employee->request('GET', $detailUrl);
        $detail = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertTrue($detail['canResubmitForm']);
        $employee->request('GET', $prepareUrl);
        static::assertSame(200, $employee->getResponse()->getStatusCode());
        $form = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertNotSame($binding['bindingId'], $form['bindingId']);
        static::assertEquals($values, $form['values']);
        $form['values']['amount'] = 300;
        $newPath = self::PATH . '/submissions/' . Uuid::randomHex();
        $employee->jsonRequest('PUT', $newPath, ['bindingId' => $form['bindingId'], 'values' => $form['values']]);
        static::assertSame(200, $employee->getResponse()->getStatusCode());
        $new = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertNotSame($receipt['requestId'], $new['requestId']);
        static::assertNotSame($receipt['instanceId'], $new['instanceId']);
        $employee->request('GET', '/api/_action/approval-flow/requests/' . $new['requestId']);
        $submitted = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame([$newReviewer->getUserId()], array_column($submitted['tasks'], 'assigneeId'));
        $employee->request('GET', $detailUrl);
        $original = json_decode((string) $employee->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('withdrawn', $original['request']['status']);
        static::assertSame(250, $original['form']['amount']);
        static::assertSame('Correct amount', $original['withdrawal']['reason']);
    }

    private function activateTransferForm(string $reviewerId, int $bindingRevision = 0): string
    {
        $container = static::getContainer();
        $context = Context::createDefaultContext();
        $graph = str_replace(
            ['"formSchemaRef": "payment:transfer"', 'payment:transfer', 'finance-user'],
            ['"formSchemaRef": "urn:shopwell:form:transfer:1.0.0"', 'approval:transfer', $reviewerId],
            GraphFixture::json(),
        );
        $draft = $container->get(ApprovalDraftService::class)->create('Transfer application', $graph, $context);
        $releases = $container->get(ApprovalReleaseService::class);
        $release = $releases->publish($draft->definitionId, 1, $releases->preview($draft, 1), $context);
        $bindings = $container->get(ApprovalBindingService::class);
        $bindings->activateRelease('approval:transfer', '1.0.0', $release->id, $bindingRevision, $bindingRevision, $context);

        return $release->id;
    }

    private function withReviewBranches(string $graphJson): string
    {
        $graph = json_decode($graphJson, flags: \JSON_THROW_ON_ERROR);
        static::assertInstanceOf(\stdClass::class, $graph);
        static::assertIsArray($graph->connections);
        static::assertInstanceOf(\stdClass::class, $graph->connections[0]);
        static::assertIsArray($graph->nodes);
        static::assertInstanceOf(\stdClass::class, $graph->nodes[2]);
        static::assertIsArray($graph->nodes[2]->ports);
        static::assertInstanceOf(\stdClass::class, $graph->nodes[2]->ports[0]);
        $graph->nodes[2]->ports[0]->cardinality = 'many';
        $graph->nodes[] = [
            'id' => 'route', 'type' => 'core:condition', 'typeVersion' => '1.0.0',
            'config' => ['branches' => [
                [
                    'id' => 'medical', 'label' => 'Medical review',
                    'groups' => [
                        [['field' => 'categories', 'operator' => 'containsAll', 'value' => ['annual', 'medical']]],
                        [['field' => 'departure', 'operator' => 'before', 'value' => '2028-03-01']],
                        [['field' => 'days', 'operator' => '>=', 'value' => 2.5]],
                        [['field' => 'expenses', 'operator' => 'columnSum', 'value' => (object) ['column' => 'amount', 'comparison' => '>=', 'threshold' => 0.3]]],
                    ],
                ],
                ['id' => 'sealed', 'label' => 'Additional review', 'groups' => [
                    [['field' => 'requiresSeal', 'operator' => '=', 'value' => true]],
                    [['field' => 'categories', 'operator' => 'containsAny', 'value' => ['annual', 'medical']]],
                ]],
                ['id' => 'unsealed', 'label' => 'No seal', 'groups' => [[['field' => 'requiresSeal', 'operator' => '=', 'value' => false]]]],
                ['id' => 'provided', 'label' => 'Days provided', 'groups' => [[['field' => 'days', 'operator' => 'filled']]]],
                ['id' => 'missing', 'label' => 'Days omitted', 'groups' => [[['field' => 'days', 'operator' => 'notFilled']]]],
            ]],
            'ports' => [
                ['id' => 'in', 'direction' => 'input', 'channel' => 'control', 'cardinality' => 'one'],
                ['id' => 'medical', 'direction' => 'output', 'channel' => 'control', 'cardinality' => 'one'],
                ['id' => 'sealed', 'direction' => 'output', 'channel' => 'control', 'cardinality' => 'one'],
                ['id' => 'unsealed', 'direction' => 'output', 'channel' => 'control', 'cardinality' => 'one'],
                ['id' => 'provided', 'direction' => 'output', 'channel' => 'control', 'cardinality' => 'one'],
                ['id' => 'missing', 'direction' => 'output', 'channel' => 'control', 'cardinality' => 'one'],
                ['id' => 'fallback', 'direction' => 'output', 'channel' => 'control', 'cardinality' => 'one'],
            ],
            'position' => ['x' => 0, 'y' => 100], 'extensions' => new \stdClass(),
        ];
        static::assertInstanceOf(\stdClass::class, $graph->nodes[1]);
        static::assertInstanceOf(\stdClass::class, $graph->connections[1]);
        foreach (['ordinary-review', 'seal-review', 'standard-review', 'provided-review', 'missing-review'] as $target) {
            $review = clone $graph->nodes[1];
            $review->id = $target;
            $graph->nodes[] = $review;
            $toEnd = clone $graph->connections[1];
            $toEnd->id = $target . '-end';
            $toEnd->source = $target;
            $graph->connections[] = $toEnd;
        }
        $graph->nodes[1]->name = 'Medical leave review';
        $graph->connections[0]->target = 'route';
        foreach (['medical' => 'review', 'sealed' => 'seal-review', 'unsealed' => 'standard-review', 'provided' => 'provided-review', 'missing' => 'missing-review', 'fallback' => 'ordinary-review'] as $port => $target) {
            $graph->connections[] = [
                'id' => 'route-' . $port, 'source' => 'route', 'sourcePort' => $port,
                'target' => $target, 'targetPort' => 'in', 'condition' => ['kind' => 'always'], 'extensions' => new \stdClass(),
            ];
        }

        return json_encode($graph, \JSON_THROW_ON_ERROR);
    }
}
