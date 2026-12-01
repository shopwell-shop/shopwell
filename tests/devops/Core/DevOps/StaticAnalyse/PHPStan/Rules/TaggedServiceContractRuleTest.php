<?php declare(strict_types=1);

namespace Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules;

use PHPStan\Rules\Rule;
use PHPStan\Symfony\XmlServiceMapFactory;
use PHPStan\Testing\RuleTestCase;
use Shopwell\Core\DevOps\StaticAnalyze\PHPStan\Rules\TaggedServiceContractRule;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\Contract;
use Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\WrongContract;

/**
 * @internal
 *
 * @extends RuleTestCase<TaggedServiceContractRule>
 */
#[Package('framework')]
class TaggedServiceContractRuleTest extends RuleTestCase
{
    public function testRule(): void
    {
        $fixtureDir = __DIR__ . '/data/TaggedServiceContractRule';

        $this->analyse([
            $fixtureDir . '/BadTaggedService.php',
            $fixtureDir . '/Contract.php',
            $fixtureDir . '/GoodTaggedService.php',
            $fixtureDir . '/InternalContract.php',
            $fixtureDir . '/InternalContractConsumer.php',
            $fixtureDir . '/LocatorConsumer.php',
            $fixtureDir . '/MappedConsumer.php',
            $fixtureDir . '/UnmappedConsumer.php',
            $fixtureDir . '/UnmappedContract.php',
            $fixtureDir . '/UnionMappedConsumer.php',
            $fixtureDir . '/WrongContract.php',
            $fixtureDir . '/WrongMappedConsumer.php',
            $fixtureDir . '/WrongLocatorConsumer.php',
        ], [
            [
                'Service "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\BadTaggedService" is tagged with "test.mapped" but its class "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\BadTaggedService" does not implement or extend the configured tag contract "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\Contract".',
                5,
            ],
            [
                'Tagged service tag "test.unmapped" is consumed as "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\UnmappedContract", but the tag has no declared contract in TaggedServiceContractRule. Add the tag contract to the rule configuration or mark "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\UnmappedContract" as @internal.',
                5,
            ],
            [
                'Service "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\WrongLocatorConsumer" injects a locator containing "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\GoodTaggedService" into parameter $services, which expects "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\WrongContract".',
                7,
            ],
            [
                'Service "test.declared_locator" injects services tagged with "test.mapped" into parameter $services, but the parameter is not typed as the configured tag contract "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\Contract".',
                7,
            ],
            [
                'Service "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\WrongMappedConsumer" injects services tagged with "test.mapped" into parameter $services, but the parameter is not typed as the configured tag contract "Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule\Contract".',
                5,
            ],
        ]);
    }

    protected function getRule(): Rule
    {
        $fixtureDir = __DIR__ . '/data/TaggedServiceContractRule';

        /** @phpstan-ignore phpstanApi.constructor */
        $factory = new XmlServiceMapFactory($fixtureDir . '/container.xml');

        /** @phpstan-ignore phpstanApi.method */
        return new TaggedServiceContractRule($factory->create(), self::createReflectionProvider(), [
            'test.mapped' => Contract::class,
            'test.union' => [Contract::class, WrongContract::class],
        ], [], $fixtureDir . '/container.xml');
    }
}
