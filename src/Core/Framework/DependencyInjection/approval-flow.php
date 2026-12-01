<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\DependencyInjection;

use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalDesignController;
use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalReleaseController;
use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalRequestController;
use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalTaskController;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingHeadDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingService;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Binding\Command\ApprovalBusinessTypeListCommand;
use Shopwell\Core\Framework\ApprovalFlow\Definition\ApprovalFlowDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\Command\GraphDiagnoseCommand;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\GraphDiagnostics;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftService;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftStore;
use Shopwell\Core\Framework\ApprovalFlow\Draft\ApprovalDraftWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionCancellation;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionPreparation;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalFlowExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalNodeContextLoader;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalNodeEntry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalProgressionRunner;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalReleaseLoader;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalTransitionPlanner;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Branch\ApprovalExecutionBranchDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\AdvanceApprovalHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ApprovalReturnStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\EnterApprovalNodeHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\EnterEndNodeHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\EnterStartNodeHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\ReturnApprovalHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\StartInstanceHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Command\WithdrawInstanceHandler;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\NodeEffectValidator;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\ApprovalExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\EndExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\NodeExecutorRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\StartExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\SubflowExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceCompletion;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Operation\ApprovalOperationDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ActivateRoutes;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ApprovalExecutionPlanWriter;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CloseScope;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CompleteExecution;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CompleteInstance;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CreateApprovalTasks;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\MarkExecutionAdvanced;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenScope;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenSubflow;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\RejectInstance;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ReturnFromSubflow;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ReturnToApproval;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\WaitForArrival;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\AllApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\AnyApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\ApprovalPolicyRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\SequentialApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Policy\SingleApprovalPolicy;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalExecutionScopeStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Scope\ApprovalScopeWriter;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalAssigneeResolver;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalDecisionEvaluator;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskAssignments;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskDecisionStore;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskGroupWriter;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\ApprovalTaskNotifier;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\InitiatorAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\UserAssigneeSource;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Timeout\ApprovalTaskTimeoutRunner;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormResubmission;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphCodec;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Command\NodeTypeListCommand;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\NodeTypeSourceDirectory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\YamlNodeTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Mutation\GraphMutator;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\CoreNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompilerRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeConfigurationCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionBindingSubscriber;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoice;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoiceSet;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionColumnSum;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionDate;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionOperatorRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionPresence;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionRuleValidator;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionScalar;
use Shopwell\Core\Framework\ApprovalFlow\Node\Copy\ApprovalCopyDelivery;
use Shopwell\Core\Framework\ApprovalFlow\Node\Copy\CopyExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Node\Copy\CopyNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelGraphValidator;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelJoinExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelSplitExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Publication\ApprovalReleaseCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Publication\Artifact\ArtifactManifestLoader;
use Shopwell\Core\Framework\ApprovalFlow\Publication\GraphPlanCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Publication\GraphPublicationPreflight;
use Shopwell\Core\Framework\ApprovalFlow\Publication\NodePlanCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalDesignCatalog;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalDiagramReader;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalFormReader;
use Shopwell\Core\Framework\ApprovalFlow\Query\ApprovalRequestQuery;
use Shopwell\Core\Framework\ApprovalFlow\Query\Participant\ApprovalParticipantAccess;
use Shopwell\Core\Framework\ApprovalFlow\Query\Participant\ApprovalParticipantDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseLoadedSubscriber;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseService;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseStore;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseWriteGuard;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestReminder;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestStore;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultDispatcher;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultHandlerRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultOutbox;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultStore;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\DeliverApprovalResultsTask;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\DeliverApprovalResultsTaskHandler;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\ProgressApprovalFlowsTask;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\ProgressApprovalFlowsTaskHandler;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\RemindOverdueApprovalsTask;
use Shopwell\Core\Framework\ApprovalFlow\ScheduledTask\RemindOverdueApprovalsTaskHandler;
use Shopwell\Core\Framework\ApprovalFlow\Telemetry\ApprovalFlowHealthCollector;
use Shopwell\Core\Framework\Notification\NotificationService;
use Shopwell\Core\Framework\Telemetry\Metrics\Meter;
use Symfony\Component\Config\Resource\FileResource;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\Filesystem\Filesystem;
use Symfony\Component\Messenger\MessageBusInterface;

use function Symfony\Component\DependencyInjection\Loader\Configurator\closure;
use function Symfony\Component\DependencyInjection\Loader\Configurator\inline_service;
use function Symfony\Component\DependencyInjection\Loader\Configurator\service;
use function Symfony\Component\DependencyInjection\Loader\Configurator\tagged_iterator;
use function Symfony\Component\DependencyInjection\Loader\Configurator\tagged_locator;

return static function (ContainerConfigurator $container, ContainerBuilder $builder): void {
    $services = $container->services();
    $filesystem = new Filesystem();
    $graphSchemaFile = __DIR__ . '/../ApprovalFlow/Resources/schema/graph/1.0.0/approval-graph.schema.json';
    $builder->addResource(new FileResource($graphSchemaFile));
    $graphSchema = $filesystem->readFile($graphSchemaFile);
    $timeoutPolicies = tagged_locator('approval_flow.timeout_policy', 'type');
    $services->set(ApprovalDesignCatalog::class)->args([
        service(NodeTypeRegistry::class), service(ApprovalBusinessTypeRegistry::class), service(ApprovalPolicyRegistry::class), $timeoutPolicies, $graphSchema,
    ]);
    $services->set(ApprovalFormReader::class);
    $services->set(ApprovalDiagramReader::class)->args([service(NodeTypeRegistry::class)]);
    $services->set(ApprovalRequestQuery::class)->args([
        service('approval_flow_request.repository'), service('approval_flow_execution.repository'), service('approval_flow_operation.repository'), service(ApprovalFormReader::class),
        service('user.repository'), service(Connection::class), service('approval_flow_execution_scope.repository'), service(ApprovalDiagramReader::class), service('event_dispatcher'), service(ApprovalFormResubmission::class),
        tagged_locator('approval_flow.participant_view', 'view'),
    ]);
    $services->set(ApprovalDesignController::class)->args([service(ApprovalDesignCatalog::class), service(GraphDiagnostics::class), service(ApprovalDraftService::class)])->tag('controller.service_arguments');
    $services->set(ApprovalReleaseController::class)->args([
        service(ApprovalDraftService::class), service(ApprovalReleaseService::class), service(ApprovalBindingService::class),
    ])->tag('controller.service_arguments');
    $services->set(ApprovalTaskController::class)
        ->args([service(ApprovalInstanceService::class), service(Connection::class), service(MessageBusInterface::class), service('logger')])
        ->tag('controller.service_arguments');
    $services->set(ApprovalRequestReminder::class)->args([service(Connection::class), service(ApprovalTaskNotifier::class)]);
    $services->set(ApprovalRequestController::class)->args([service(ApprovalRequestQuery::class), service(ApprovalRequestReminder::class)])->tag('controller.service_arguments');

    $services->set(ApprovalProgressionRunner::class)
        ->args([
            service(ApprovalInstanceStore::class), service(ApprovalInstanceService::class), service('logger'),
            service(Meter::class)->nullOnInvalid(), service(ClockInterface::class),
        ])
        ->tag('messenger.message_handler');
    $services->set(ApprovalFlowHealthCollector::class)
        ->args([service(ApprovalInstanceStore::class), service(Connection::class), service(ClockInterface::class)])
        ->tag('shopwell.telemetry.periodic_metric_collector');
    $services->set(ProgressApprovalFlowsTask::class)->tag('shopwell.scheduled.task');
    $services->set(ProgressApprovalFlowsTaskHandler::class)
        ->args([service('scheduled_task.repository'), service('logger'), service(ApprovalProgressionRunner::class)])
        ->tag('messenger.message_handler');

    $services->set(ApprovalTaskTimeoutRunner::class)
        ->args([
            service(Connection::class),
            service('approval_flow_task.repository'),
            service(ApprovalInstanceWriteGuard::class),
            service(ApprovalExecutionScopeStore::class),
            service(ApprovalReleaseLoader::class),
            $timeoutPolicies,
            service(ClockInterface::class),
            service('logger'),
        ]);
    $services->set(RemindOverdueApprovalsTask::class)->tag('shopwell.scheduled.task');
    $services->set(RemindOverdueApprovalsTaskHandler::class)
        ->args([service('scheduled_task.repository'), service('logger'), service(ApprovalTaskTimeoutRunner::class)])
        ->tag('messenger.message_handler');

    $services->set(ApprovalRequestDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalRequestStore::class)->args([
        service(Connection::class), service('approval_flow_request.repository'), service(ApprovalInstanceWriteGuard::class), service(ClockInterface::class),
    ]);
    $services->set(ApprovalRequestService::class)->args([
        service(ApprovalRequestStore::class), service(ApprovalBindingService::class), service(GraphSchemaValidator::class), service(ApprovalInstanceStore::class),
    ]);

    $services->set(ApprovalBindingDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalBindingHeadDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalBindingWriteGuard::class)->tag('kernel.event_subscriber');
    $services->set(ApprovalBindingStore::class)->args([
        service(Connection::class), service('approval_flow_binding.repository'), service('approval_flow_binding_head.repository'), service(ApprovalBindingWriteGuard::class), service(ClockInterface::class),
    ]);
    $services->set(ApprovalBindingService::class)->args([
        service(ApprovalBindingStore::class), service(ApprovalBusinessTypeRegistry::class), service(ApprovalReleaseLoader::class), service('event_dispatcher'),
    ]);

    $services->set(ApprovalBusinessTypeRegistry::class)
        ->args([tagged_iterator('approval_flow.business_type_loader'), tagged_iterator('approval_flow.business_type_provider')]);
    $services->set(ApprovalBusinessTypeListCommand::class)
        ->args([service(ApprovalBusinessTypeRegistry::class)])
        ->tag('console.command');

    $services->set(ApprovalInstanceDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalNodeExecutionDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalExecutionScopeDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalExecutionBranchDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalOperationDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalParticipantDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalParticipantAccess::class)->args([service('approval_flow_participant.repository'), service(ApprovalInstanceWriteGuard::class)]);
    $services->set(ApprovalCopyDelivery::class)->args([
        service(ApprovalParticipantAccess::class), service('user.repository'),
        service(NotificationService::class), service(Connection::class),
    ])->tag('kernel.event_subscriber')->tag('approval_flow.participant_view', ['view' => ApprovalCopyDelivery::VIEW]);
    $services->set(ApprovalTaskDefinition::class)->tag('shopwell.entity.definition');
    $services->set(DeliverApprovalResultsTask::class)->tag('shopwell.scheduled.task');
    $services->set(DeliverApprovalResultsTaskHandler::class)
        ->args([service('scheduled_task.repository'), service('logger'), service(ApprovalResultDispatcher::class)])
        ->tag('messenger.message_handler');
    $services->set(ApprovalResultHandlerRegistry::class)->args([tagged_iterator('approval_flow.result_handler'), tagged_iterator('approval_flow.result_handler_provider')]);
    $services->set(ApprovalResultDispatcher::class)->args([
        service(ApprovalResultOutbox::class), service('approval_flow_request.repository'), service('approval_flow_binding.repository'),
        service(ApprovalResultHandlerRegistry::class), service('logger'), service(Meter::class)->nullOnInvalid(),
    ]);
    $services->set(ApprovalResultDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalResultStore::class)->args([
        service(Connection::class), service('approval_flow_result.repository'), service(ApprovalInstanceWriteGuard::class), service(ClockInterface::class),
    ]);
    $services->set(ApprovalResultOutbox::class)->args([service(Connection::class), service(ClockInterface::class)]);
    $services->set(ApprovalInstanceWriteGuard::class)->tag('kernel.event_subscriber');
    $services->set(UserAssigneeSource::class)->tag('approval_flow.assignee_source', ['identity' => UserAssigneeSource::IDENTITY]);
    $services->set(InitiatorAssigneeSource::class)->tag('approval_flow.assignee_source', ['identity' => 'core:initiator@1.0.0']);
    $assigneeSources = tagged_locator('approval_flow.assignee_source', 'identity');
    $services->set(ApprovalAssigneeResolver::class)->args([service(Connection::class), $assigneeSources]);
    $services->set(SingleApprovalPolicy::class)->tag('approval_flow.approval_policy');
    $services->set(AllApprovalPolicy::class)->tag('approval_flow.approval_policy');
    $services->set(AnyApprovalPolicy::class)->tag('approval_flow.approval_policy');
    $services->set(SequentialApprovalPolicy::class)->tag('approval_flow.approval_policy');
    $services->set(ApprovalPolicyRegistry::class)->args([tagged_iterator('approval_flow.approval_policy')]);
    $services->set(ApprovalDecisionEvaluator::class)->lazy()->args([service(ApprovalPolicyRegistry::class), service(ApprovalReleaseLoader::class)]);
    $services->set(ApprovalTaskDecisionStore::class)->args([
        service(Connection::class),
        service('approval_flow_task.repository'),
        service('approval_flow_execution.repository'),
        service(ApprovalInstanceWriteGuard::class),
        service(ApprovalDecisionEvaluator::class),
        service(ApprovalExecutionStore::class),
        service(ApprovalExecutionScopeStore::class),
        service(ApprovalTaskGroupWriter::class),
        service(ClockInterface::class),
    ]);
    $services->set(ApprovalExecutionScopeStore::class)->args([service(Connection::class)]);
    $services->set(ApprovalNodeContextLoader::class)->args([service(Connection::class), service(ApprovalExecutionScopeStore::class)]);
    $services->set(ApprovalExecutionStore::class)->args([
        service(Connection::class), service('approval_flow_execution.repository'), service(ApprovalInstanceWriteGuard::class), service(ApprovalExecutionScopeStore::class),
    ]);
    $services->set(ApprovalTaskGroupWriter::class)->args([
        service(Connection::class), service('approval_flow_task.repository'), service(ApprovalExecutionStore::class), service(ApprovalInstanceWriteGuard::class), service(ClockInterface::class),
    ]);
    $services->set(ApprovalExecutionCancellation::class)->args([
        service(Connection::class), service(ApprovalExecutionStore::class), service(ApprovalTaskGroupWriter::class),
        service('approval_flow_execution_scope.repository'), service('approval_flow_execution_branch.repository'), service(ApprovalInstanceWriteGuard::class),
    ]);
    $services->set(ApprovalReturnStore::class)->args([service(Connection::class), service(ApprovalExecutionStore::class), service(ApprovalTaskGroupWriter::class)]);
    $services->set(ApprovalInstanceCompletion::class)->args([service(Connection::class), service(ApprovalExecutionStore::class)]);
    $services->set(ApprovalScopeWriter::class)->args([
        service(Connection::class), service(ApprovalExecutionStore::class), service(ApprovalExecutionScopeStore::class),
        service('approval_flow_execution_scope.repository'), service('approval_flow_execution_branch.repository'), service(ApprovalExecutionCancellation::class), service(ApprovalInstanceWriteGuard::class),
    ]);
    $services->set(ApprovalExecutionPlanWriter::class)->args([
        service(ApprovalExecutionStore::class),
        service(ApprovalExecutionScopeStore::class),
        [
            CloseScope::class => closure([service(ApprovalScopeWriter::class), 'closeScope']),
            CompleteExecution::class => closure([service(ApprovalExecutionStore::class), 'completeExecution']),
            MarkExecutionAdvanced::class => closure([service(ApprovalExecutionStore::class), 'markAdvanced']),
            ActivateRoutes::class => closure([service(ApprovalScopeWriter::class), 'activateRoutes']),
            OpenScope::class => closure([service(ApprovalScopeWriter::class), 'openScope']),
            OpenSubflow::class => closure([service(ApprovalScopeWriter::class), 'openSubflow']),
            CreateApprovalTasks::class => closure([service(ApprovalTaskGroupWriter::class), 'open']),
            WaitForArrival::class => closure([service(ApprovalExecutionStore::class), 'waitForArrival']),
            ReturnToApproval::class => closure([service(ApprovalReturnStore::class), 'returnToApproval']),
            RejectInstance::class => closure([service(ApprovalExecutionCancellation::class), 'reject']),
            CompleteInstance::class => closure([service(ApprovalInstanceCompletion::class), 'complete']),
            ReturnFromSubflow::class => closure([service(ApprovalScopeWriter::class), 'returnFromSubflow']),
        ],
    ]);
    $services->set(ApprovalTransitionPlanner::class);
    $services->set(ApprovalExecutionPreparation::class)->args([
        service(ApprovalExecutionScopeStore::class),
        service(ApprovalNodeContextLoader::class),
        service(ApprovalNodeEntry::class),
        service(ApprovalTransitionPlanner::class),
        service(ApprovalAssigneeResolver::class),
        service(ApprovalPolicyRegistry::class),
        service(ApprovalReleaseLoader::class),
    ]);
    $services->set(ApprovalFlowExecutor::class)->args([
        service(ApprovalExecutionStore::class), service(ApprovalExecutionScopeStore::class), service(ApprovalExecutionPlanWriter::class), service(ApprovalExecutionPreparation::class), service(ApprovalReleaseLoader::class), service('event_dispatcher'),
    ]);
    $services->set(StartInstanceHandler::class)->args([
        service(ApprovalExecutionStore::class), service(ApprovalFlowExecutor::class), service(ApprovalReleaseLoader::class), service('approval_flow_task.repository'),
    ]);
    $services->set(WithdrawInstanceHandler::class)->args([service(ApprovalExecutionCancellation::class)]);
    $entryServices = [
        service(ApprovalFlowExecutor::class), service(ApprovalNodeEntry::class), service(ApprovalReleaseLoader::class), service(ApprovalExecutionPreparation::class),
    ];
    $services->set(EnterStartNodeHandler::class)->args([service(ApprovalExecutionStore::class), ...$entryServices]);
    $services->set(EnterApprovalNodeHandler::class)->args([
        service(ApprovalExecutionStore::class), service(ApprovalExecutionScopeStore::class), service(ApprovalNodeContextLoader::class), ...$entryServices,
    ]);
    $services->set(EnterEndNodeHandler::class)->args([service(ApprovalExecutionStore::class), service(ApprovalExecutionScopeStore::class), ...$entryServices]);
    $advanceApprovalArgs = [
        service(ApprovalExecutionStore::class),
        service(ApprovalExecutionScopeStore::class),
        service(ApprovalFlowExecutor::class),
        service(ApprovalReleaseLoader::class),
        service(ApprovalTransitionPlanner::class),
    ];
    $services->set(AdvanceApprovalHandler::class)->args([...$advanceApprovalArgs, false]);
    $services->set('approval_flow.progress_handler', AdvanceApprovalHandler::class)->args([...$advanceApprovalArgs, true]);
    $services->set(ReturnApprovalHandler::class)->args([
        service(ApprovalTaskDecisionStore::class),
        service(ApprovalExecutionStore::class),
        service(ApprovalExecutionScopeStore::class),
        service(ApprovalReturnStore::class),
        service(ApprovalReleaseLoader::class),
        service(ApprovalExecutionPreparation::class),
        service(ApprovalFlowExecutor::class),
        service('event_dispatcher'),
    ]);
    $services->set(ApprovalTaskAssignments::class)->args([
        service(Connection::class),
        service(ApprovalTaskDecisionStore::class),
        service('approval_flow_task.repository'),
        service(ApprovalInstanceWriteGuard::class),
        service(ClockInterface::class),
    ]);
    $services->set(ApprovalInstanceStore::class)
        ->args([
            service(Connection::class),
            service('approval_flow_instance.repository'),
            service('approval_flow_operation.repository'),
            service(ApprovalInstanceWriteGuard::class),
            [
                ApprovalInstanceStore::START => service(StartInstanceHandler::class),
                ApprovalInstanceStore::WITHDRAW => service(WithdrawInstanceHandler::class),
                ApprovalInstanceStore::ENTER_START => service(EnterStartNodeHandler::class),
                ApprovalInstanceStore::ENTER_APPROVAL => service(EnterApprovalNodeHandler::class),
                ApprovalInstanceStore::ADVANCE_APPROVAL => service(AdvanceApprovalHandler::class),
                ApprovalInstanceStore::PROGRESS => service('approval_flow.progress_handler'),
                ApprovalInstanceStore::ENTER_END => service(EnterEndNodeHandler::class),
            ],
            service(ApprovalTaskDecisionStore::class),
            service(ApprovalResultStore::class),
            service(ReturnApprovalHandler::class),
            service(ApprovalTaskAssignments::class),
            service(Meter::class)->nullOnInvalid(),
        ]);
    $services->set(ApprovalInstanceService::class)
        ->args([service(ApprovalInstanceStore::class)]);

    $services->set(ApprovalReleaseDefinition::class)->tag('shopwell.entity.definition');
    $services->set(ApprovalReleaseLoadedSubscriber::class)->args([service(ApprovalBindingStore::class)])->tag('kernel.event_subscriber');
    $services->set(ApprovalReleaseWriteGuard::class)->tag('kernel.event_subscriber');
    $services->set(ApprovalReleaseStore::class)
        ->args([service(Connection::class), service('approval_flow_release.repository')]);
    $services->set(ApprovalReleaseService::class)
        ->args([service(ApprovalReleaseStore::class), service(ApprovalReleaseCompiler::class)]);
    $services->set(ApprovalReleaseLoader::class)
        ->lazy()
        ->args([service(ApprovalReleaseStore::class), service(ApprovalReleaseCompiler::class), service(GraphJsonDecoder::class), service(Meter::class)->nullOnInvalid()]);
    $services->set(NodeEffectValidator::class);
    // Resolve deployment artifacts only when a command actually loads a release.
    $services->set(ApprovalNodeEntry::class)
        ->lazy()
        ->args([
            service(NodeConfigurationCompiler::class),
            service(NodeExecutorRegistry::class),
            service(NodeTypeRegistry::class),
            service(NodeEffectValidator::class),
        ]);
    $services->set(ApprovalFlowDefinition::class)
        ->tag('shopwell.entity.definition');
    $services->set(ApprovalDraftDefinition::class)
        ->tag('shopwell.entity.definition');
    $services->set(ApprovalDraftWriteGuard::class)
        ->tag('kernel.event_subscriber');
    $services->set(ApprovalDraftStore::class)
        ->args([
            service(Connection::class),
            service('approval_flow_definition.repository'),
            service('approval_flow_draft.repository'),
        ]);
    $services->set(ApprovalDraftService::class)
        ->args([
            service(ApprovalDraftStore::class),
            service(GraphCodec::class),
            service(GraphMutator::class),
        ]);

    $services->set(YamlNodeTypeLoader::class)
        ->args([
            service('filesystem'),
            [inline_service(NodeTypeSourceDirectory::class)->args(['core', __DIR__ . '/../ApprovalFlow/Resources/node-types'])],
        ])
        ->tag('approval_flow.node_type_loader');

    $services->set(NodeTypeRegistry::class)
        ->args([tagged_iterator('approval_flow.node_type_loader')]);

    $services->set(NodeTypeListCommand::class)
        ->args([service(NodeTypeRegistry::class)])
        ->tag('console.command');

    $services->set(GraphSchemaValidator::class);
    $services->set(GraphJsonDecoder::class);
    $services->set(GraphDiagnostics::class)
        ->args([service(NodeTypeRegistry::class), service(GraphSchemaValidator::class), $graphSchema, service(GraphJsonDecoder::class), tagged_iterator('approval_flow.graph_topology_validator')]);
    $services->set(GraphCodec::class)
        ->args([service(GraphDiagnostics::class), service(GraphJsonDecoder::class)]);
    $services->set(GraphPublicationPreflight::class)
        ->args([
            service(GraphCodec::class),
            service(NodeTypeRegistry::class),
            $graphSchema,
        ]);
    $services->set(GraphPlanCompiler::class)
        ->args([service(GraphPublicationPreflight::class), service(GraphJsonDecoder::class)]);
    $services->set(CoreNodeCompiler::class)
        ->args([service(NodeTypeRegistry::class), service(GraphJsonDecoder::class), service(GraphSchemaValidator::class), $timeoutPolicies, $assigneeSources])
        ->tag('approval_flow.node_compiler');
    foreach ([ConditionScalar::class, ConditionChoice::class, ConditionChoiceSet::class, ConditionColumnSum::class, ConditionDate::class, ConditionPresence::class] as $operator) {
        $services->set($operator)->tag('approval_flow.condition_operator');
    }
    $services->set(ConditionOperatorRegistry::class)->args([tagged_iterator('approval_flow.condition_operator')]);
    $services->set(ConditionRuleValidator::class)
        ->args([service(ConditionOperatorRegistry::class), service(GraphSchemaValidator::class)])
        ->tag('approval_flow.graph_topology_validator');
    $services->set(ConditionNodeCompiler::class)
        ->args([service(NodeTypeRegistry::class), service(GraphJsonDecoder::class), service(GraphSchemaValidator::class), service(ConditionOperatorRegistry::class), service(ConditionRuleValidator::class)])
        ->tag('approval_flow.node_compiler');
    $services->set(ConditionNodeExecutor::class)->args([service(ConditionOperatorRegistry::class)])->tag('approval_flow.node_executor');
    $services->set(ConditionBindingSubscriber::class)->args([service(ConditionOperatorRegistry::class)])->tag('kernel.event_subscriber');
    $services->set(CopyNodeCompiler::class)
        ->args([service(NodeTypeRegistry::class), service(GraphJsonDecoder::class), service(GraphSchemaValidator::class)])
        ->tag('approval_flow.node_compiler');
    $services->set(ParallelNodeCompiler::class)
        ->args([service(NodeTypeRegistry::class), service(GraphJsonDecoder::class), service(GraphSchemaValidator::class)])
        ->tag('approval_flow.node_compiler');
    $services->set(ParallelGraphValidator::class)->tag('approval_flow.graph_topology_validator');
    $services->set(NodeCompilerRegistry::class)
        ->args([tagged_iterator('approval_flow.node_compiler')]);
    $services->set(StartExecutor::class)->tag('approval_flow.node_executor');
    $services->set(CopyExecutor::class)->tag('approval_flow.node_executor');
    $services->set(ApprovalExecutor::class)->tag('approval_flow.node_executor');
    $services->set(EndExecutor::class)->tag('approval_flow.node_executor');
    $services->set(SubflowExecutor::class)->tag('approval_flow.node_executor');
    $services->set(ParallelSplitExecutor::class)->tag('approval_flow.node_executor');
    $services->set(ParallelJoinExecutor::class)->tag('approval_flow.node_executor');
    $services->set(NodeExecutorRegistry::class)
        ->args([tagged_iterator('approval_flow.node_executor')]);
    $services->set(NodeConfigurationCompiler::class)
        ->args([service(NodeCompilerRegistry::class), service(GraphJsonDecoder::class), service(ApprovalPolicyRegistry::class)]);
    $services->set(NodePlanCompiler::class)
        ->args([service(GraphPlanCompiler::class), service(NodeConfigurationCompiler::class), service(GraphJsonDecoder::class), service(NodeExecutorRegistry::class)]);
    $artifactSchemaFile = __DIR__ . '/../ApprovalFlow/Resources/schema/publication/1.0.0/artifact-manifest.schema.json';
    $builder->addResource(new FileResource($artifactSchemaFile));
    $services->set(ArtifactManifestLoader::class)
        ->args([
            service('filesystem'),
            service(GraphJsonDecoder::class),
            service(GraphSchemaValidator::class),
            $filesystem->readFile($artifactSchemaFile),
            '%env(resolve:APPROVAL_FLOW_ARTIFACT_MANIFEST)%',
        ]);
    $services->set(ApprovalReleaseCompiler::class)
        ->args([
            service(NodePlanCompiler::class),
            service(NodeCompilerRegistry::class),
            service(NodeExecutorRegistry::class),
            service(GraphJsonDecoder::class),
            service(ArtifactManifestLoader::class),
            service(ApprovalPolicyRegistry::class),
            $assigneeSources,
            $timeoutPolicies,
        ]);
    $services->set(GraphMutator::class)
        ->args([service(GraphCodec::class), service(GraphJsonDecoder::class)]);
    $services->set(GraphDiagnoseCommand::class)
        ->args([service('filesystem'), service(GraphDiagnostics::class)])
        ->tag('console.command');
};
