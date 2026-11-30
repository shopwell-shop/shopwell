<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\DependencyInjection;

use Doctrine\DBAL\Connection;
use Shopwell\Core\Framework\Form\Api\FormDesignController;
use Shopwell\Core\Framework\Form\Design\ChoiceFormControl;
use Shopwell\Core\Framework\Form\Design\FormControl;
use Shopwell\Core\Framework\Form\Design\FormDesignCatalog;
use Shopwell\Core\Framework\Form\Design\FormDesignCompiler;
use Shopwell\Core\Framework\Form\Design\FormDesignStore;
use Shopwell\Core\Framework\Form\Design\FormDraftDefinition;
use Shopwell\Core\Framework\Form\Design\LineItemsFormControl;
use Shopwell\Core\Framework\Form\FormReleaseStore;
use Shopwell\Core\Framework\Form\FormSubmissionDraftStore;
use Shopwell\Core\Framework\Form\PublishedFormRegistry;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;

use function Symfony\Component\DependencyInjection\Loader\Configurator\service;
use function Symfony\Component\DependencyInjection\Loader\Configurator\tagged_iterator;

return static function (ContainerConfigurator $container): void {
    $services = $container->services();
    $illustrations = '/administration/administration/static/img/experience-studio/element-icons/form-';
    $controls = [
        'string' => ['regular-align-left', ['type' => 'string']],
        'integer' => ['regular-hashtag', ['type' => 'integer']],
        'boolean' => ['regular-check-square', ['type' => 'boolean']],
        'email' => ['regular-envelope', ['type' => 'string', 'format' => 'email']],
        'date' => ['regular-calendar', ['type' => 'string', 'format' => 'date']],
        'number' => ['regular-list-numbered-xs', ['type' => 'number']],
    ];
    foreach ($controls as $type => [$icon, $schema]) {
        $services->set('form.control.' . $type, FormControl::class)
            ->args([$type, 'sw-form-design.controls.' . $type, $icon, $schema])
            ->arg('$illustration', $illustrations . $type . '.svg')
            ->arg('$groupSnippet', $type === 'boolean' ? 'sw-form-design.groups.selection' : 'sw-form-design.groups.input')
            ->tag('shopwell.form.control')
            ->tag('shopwell.form.line_item_column');
    }

    $services->set(LineItemsFormControl::class)
        ->args([tagged_iterator('shopwell.form.line_item_column')])->tag('shopwell.form.control');
    $services->set('form.control.singleChoice', ChoiceFormControl::class)
        ->args(['singleChoice', 'regular-circle', false, $illustrations . 'single-choice.svg'])->tag('shopwell.form.control');
    $services->set('form.control.multiChoice', ChoiceFormControl::class)
        ->args(['multiChoice', 'regular-check-square', true, $illustrations . 'multi-choice.svg'])->tag('shopwell.form.control');

    $services->set(FormDraftDefinition::class)->tag('shopwell.entity.definition');
    $services->set(FormDesignCatalog::class)->args([tagged_iterator('shopwell.form.template', 'label'), tagged_iterator('shopwell.form.control')]);
    $services->set(FormDesignCompiler::class)->args([service(FormDesignCatalog::class)]);
    $services->set(FormReleaseStore::class)->args([service(Connection::class)]);
    $services->set(FormSubmissionDraftStore::class)->args([service(Connection::class)]);
    $services->set(FormDesignStore::class)->args([service(Connection::class), service(FormDesignCompiler::class), service(FormReleaseStore::class)]);
    $services->set(FormDesignController::class)->args([service(FormDesignCatalog::class), service(FormDesignStore::class)])->tag('controller.service_arguments');
    $services->set(PublishedFormRegistry::class)->args([tagged_iterator('shopwell.form.release'), service(FormReleaseStore::class)]);
};
