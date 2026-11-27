<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\Framework\Form;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormEntryLoader;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\Form\Design\FormControl;
use Shopwell\Core\Framework\Form\Design\FormDesignCatalog;
use Shopwell\Core\Framework\Form\Design\FormDesignCompiler;
use Shopwell\Core\Framework\Form\Design\FormDesignStore;
use Shopwell\Core\Framework\Form\Design\FormDraftEntity;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Form\FormReleaseStore;
use Shopwell\Core\Framework\Form\PublishedFormRegistry;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\DatabaseTransactionBehaviour;
use Shopwell\Core\Framework\Test\TestCaseBase\KernelTestBehaviour;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class FormDesignStoreTest extends TestCase
{
    use DatabaseTransactionBehaviour;
    use KernelTestBehaviour;

    public function testPluginFieldSettingsSurviveReopeningAndTemplateReuse(): void
    {
        $control = new class('travel:airport', 'travel.airport', 'regular-globe', ['type' => 'string'], 'travel-airport-preview', 'travel-airport-settings') extends FormControl {
            public function getConstraints(array $settings): array
            {
                return isset($settings['airports']) ? ['enum' => $settings['airports']] : [];
            }
        };
        $catalog = new FormDesignCatalog([], [$control]);
        $container = static::getContainer();
        $store = new FormDesignStore($container->get(Connection::class), new FormDesignCompiler($catalog), $container->get(FormReleaseStore::class));
        $id = Uuid::randomHex();
        $settings = ['airports' => ['HKG', 'SHA']];
        $field = ['kind' => $control->kind, 'key' => 'destination', 'label' => 'Destination', 'required' => true, 'settings' => $settings];
        $store->save($id, 0, ['name' => 'Travel', 'rows' => [[$field]]]);

        $draft = $container->get('form_draft.repository')->search(new Criteria([$id]), Context::createDefaultContext())->first();
        static::assertInstanceOf(FormDraftEntity::class, $draft);
        static::assertSame($settings, $draft->getDesign()['rows'][0][0]['settings']);
        $release = $store->publish($id, 1);
        $property = json_decode($release->schema, true, flags: \JSON_THROW_ON_ERROR)['properties']['destination'];
        static::assertSame($settings['airports'], $property['enum']);
        static::assertSame($settings, $property['x-shopwell-settings']);

        $templates = new FormDesignCatalog([$release], [$control]);
        $copy = $templates->templates()[0]['rows'][0][0];
        static::assertArrayHasKey('settings', $copy);
        static::assertSame($settings, $copy['settings']);
        static::assertSame('travel-airport-settings', $templates->controls()[$copy['kind']]['settingsComponent']);
        static::assertSame('travel-airport-preview', $templates->controls()[$copy['kind']]['previewComponent']);
        static::assertObjectNotHasProperty('enum', $templates->field($copy['kind'], 'Any airport', []));
    }

    public function testSeparateDraftsAndImmutableApprovalSchema(): void
    {
        $container = static::getContainer();
        $store = $container->get(FormDesignStore::class);
        $forms = $container->get(PublishedFormRegistry::class);
        $template = $container->get(FormDesignCatalog::class)->templates()[0];
        $design = ['name' => 'Regional transfer', 'rows' => $template['rows']];
        $first = Uuid::randomHex();
        $second = Uuid::randomHex();
        $store->save($first, 0, $design);
        $store->save($second, 0, $design);
        $original = $store->publish($first, 1);
        static::assertSame($original->id, $store->publish($first, 1)->id);
        $design['rows'][1][0]['label'] = 'Requested amount';
        $design['rows'][] = [array_pop($design['rows'][1])];
        $store->save($first, 1, $design);
        $revised = $store->publish($first, 2);
        $entry = new ApprovalFormEntryLoader($forms, $revised->id, 'regional:transfer', '1.0.0', 'regional.transfer');
        $schema = json_decode($entry->load()[0]->formSchema, true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('Requested amount', $schema['properties']['amount']['title']);
        static::assertSame(1, $schema['properties']['amount']['minimum']);
        static::assertSame(['amount'], $schema['x-shopwell-layout'][1]);
        static::assertSame($original->schema, $forms->get($original->id)->schema);
        $draft = $container->get('form_draft.repository')->search(new Criteria([$second]), Context::createDefaultContext())->first();
        static::assertInstanceOf(FormDraftEntity::class, $draft);
        static::assertSame($template['rows'][1][0]['label'], $draft->getDesign()['rows'][1][0]['label']);
        static::assertSame(1, $draft->getRevision());
        $this->expectException(FormException::class);
        $store->save($first, 1, $design);
    }
}
