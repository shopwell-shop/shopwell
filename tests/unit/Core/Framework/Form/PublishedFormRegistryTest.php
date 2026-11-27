<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Form\PublishedFormRegistry;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(PublishedFormRegistry::class)]
class PublishedFormRegistryTest extends TestCase
{
    public function testConsumersCanReadTwoExactVersionsIndependently(): void
    {
        $first = new PublishedForm('{"$id":"urn:forms:note:1","type":"object"}');
        $second = new PublishedForm('{"$id":"urn:forms:note:2","type":"object","required":["note"]}');
        $registry = new PublishedFormRegistry([$first, $second]);

        static::assertSame($first, $registry->get($first->id));
        static::assertSame($second, $registry->get($second->id));
    }

    public function testDuplicateReleasesCannotShadowAnotherPublisher(): void
    {
        $first = new PublishedForm('{"$id":"urn:forms:note:1","type":"object"}');
        $second = new PublishedForm('{"$id":"urn:forms:note:1","type":"object","required":["note"]}');

        $this->expectException(FormException::class);
        new PublishedFormRegistry([$first, $second]);
    }
}
