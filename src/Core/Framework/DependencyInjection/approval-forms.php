<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\DependencyInjection;

use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalFormController;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormEntryLoader;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormResubmission;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormResultHandler;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormSubmissionService;
use Shopwell\Core\Framework\ApprovalFlow\Form\PublishedFormEntryProvider;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestStore;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestWithdrawalEvent;
use Shopwell\Core\Framework\Form\FormReleaseStore;
use Shopwell\Core\Framework\Form\FormSubmissionDraftStore;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Form\PublishedFormRegistry;
use Symfony\Component\Config\Resource\FileResource;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\Filesystem\Filesystem;

use function Symfony\Component\DependencyInjection\Loader\Configurator\service;
use function Symfony\Component\DependencyInjection\Loader\Configurator\tagged_iterator;

return static function (ContainerConfigurator $container, ContainerBuilder $builder): void {
    $services = $container->services();
    $file = __DIR__ . '/../ApprovalFlow/Resources/forms/transfer-v1.json';
    $builder->addResource(new FileResource($file));
    $services->set('approval_flow.transfer_form.v1', PublishedForm::class)
        ->args([(new Filesystem())->readFile($file)])->tag('shopwell.form.release')->tag('shopwell.form.template', ['label' => 'sw-approval-flow.transferForm.title']);
    $services->set('approval_flow.transfer_form_entry', ApprovalFormEntryLoader::class)
        ->args([service(PublishedFormRegistry::class), 'urn:shopwell:form:transfer:1.0.0', 'approval:transfer', '1.0.0', 'sw-approval-flow.transferForm.title'])
        ->tag('approval_flow.business_type_loader')->tag('approval_flow.form_loader');
    $services->set(PublishedFormEntryProvider::class)
        ->args([service(FormReleaseStore::class), service('event_dispatcher')])
        ->tag('approval_flow.business_type_provider')->tag('approval_flow.form_entry_provider')->tag('approval_flow.result_handler_provider');
    $services->set('approval_flow.form_entries', ApprovalBusinessTypeRegistry::class)->args([tagged_iterator('approval_flow.form_loader'), tagged_iterator('approval_flow.form_entry_provider')]);
    $services->set(ApprovalFormSubmissionService::class)->args([
        service('approval_flow.form_entries'), service(ApprovalBindingStore::class), service(ApprovalRequestService::class),
        service(ApprovalRequestStore::class), service('lock.factory'), service(FormSubmissionDraftStore::class),
    ])->tag('kernel.event_listener', ['event' => ApprovalRequestWithdrawalEvent::class, 'method' => 'collectWithdrawal']);
    $services->set(ApprovalFormResubmission::class)->args([service('approval_flow_request.repository'), service('approval_flow.form_entries'), service(ApprovalBindingStore::class)]);
    $services->set(ApprovalFormController::class)->args([service(ApprovalFormSubmissionService::class), service(ApprovalFormResubmission::class)])->tag('controller.service_arguments');
    $services->set('approval_flow.transfer_form_result', ApprovalFormResultHandler::class)
        ->args(['approval:transfer', '1.0.0', service('event_dispatcher')])->tag('approval_flow.result_handler');
};
