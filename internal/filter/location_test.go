package filter

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestLocationFiltersAcrossDialects(t *testing.T) {
	engine, err := NewEngine(NewSchema())
	require.NoError(t, err)
	for _, dialect := range []DialectName{DialectSQLite, DialectMySQL, DialectPostgres} {
		for _, expression := range []string{"has_location", "!has_location", "has_location == false"} {
			statement, err := engine.CompileToStatement(context.Background(), expression, RenderOptions{Dialect: dialect})
			require.NoError(t, err)
			require.Contains(t, statement.SQL, "location")
		}
	}
}
